import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { McpError } from '@modelcontextprotocol/sdk/types.js';
import { startPg, type PgHandle } from '../../helpers/postgres.js';
import { closePool } from '../../../src/db/pool.js';
import { query } from '../../../src/db/query.js';
import { tool as insertRow } from '../../../src/tools/insert-row.js';

type PreviewOutput = {
  mode: 'preview';
  sql: string;
  estimatedRows: number;
  plan?: object;
  warnings: string[];
};

type ExecutedOutput = {
  mode: 'executed';
  sql: string;
  affectedRows: number;
  durationMs: number;
  result?: Array<Record<string, unknown>>;
};

let handle: PgHandle;

beforeAll(async () => {
  handle = await startPg('16');
  process.env.DATABASE_URL = handle.url;
  process.env.STATEMENT_TIMEOUT_MS = '5000';
  process.env.POOL_MAX = '5';

  await query(`
    CREATE TABLE public.items (
      id    serial PRIMARY KEY,
      name  text NOT NULL,
      qty   int DEFAULT 0,
      note  text
    )
  `);
  await query(`
    CREATE TABLE public.defaults_only (
      id serial PRIMARY KEY,
      ts timestamptz DEFAULT now()
    )
  `);
  await query(`
    CREATE TABLE public.children (
      id       serial PRIMARY KEY,
      items_id int NOT NULL REFERENCES public.items(id)
    )
  `);
}, 60_000);

afterAll(async () => {
  await closePool();
  if (handle) await handle.stop();
});

beforeEach(async () => {
  await query(
    'TRUNCATE public.items, public.defaults_only, public.children RESTART IDENTITY CASCADE',
  );
});

async function countT(table: string): Promise<number> {
  const r = await query<{ count: string }>(
    `SELECT count(*)::text AS count FROM ${table}`,
  );
  return Number(r.rows[0]!.count);
}

describe('insert_row tool', () => {
  it('Test 1 — happy path: insere 1 row e COUNT reflete +1', async () => {
    const before = await countT('public.items');
    expect(before).toBe(0);

    const result = (await insertRow.handler({
      table: 'items',
      values: { name: 'a', qty: 5 },
      confirm: true,
    })) as ExecutedOutput;

    expect(result.mode).toBe('executed');
    expect(result.affectedRows).toBe(1);
    expect(result.result).toBeDefined();
    expect(result.result![0]!.name).toBe('a');
    expect(result.result![0]!.qty).toBe(5);

    const after = await countT('public.items');
    expect(after).toBe(before + 1);
  });

  it('Test 2 — preview NAO insere (defense-in-depth — COUNT idempotente)', async () => {
    const before = await countT('public.items');
    expect(before).toBe(0);

    const result = (await insertRow.handler({
      table: 'items',
      values: { name: 'a' },
      confirm: false,
    })) as PreviewOutput;

    expect(result.mode).toBe('preview');
    expect(result.estimatedRows).toBe(1);
    expect(Array.isArray(result.warnings)).toBe(true);

    // PROVA CRITICA: banco nao foi mutado (stop condition #1)
    const after = await countT('public.items');
    expect(after).toBe(before);
    expect(after).toBe(0);
  });

  it('Test 3 — RETURNING customizado retorna so as colunas pedidas', async () => {
    const result = (await insertRow.handler({
      table: 'items',
      values: { name: 'b' },
      returning: ['id', 'name'],
      confirm: true,
    })) as ExecutedOutput;

    expect(result.mode).toBe('executed');
    expect(result.result).toBeDefined();
    const keys = Object.keys(result.result![0]!);
    expect(keys).toContain('id');
    expect(keys).toContain('name');
    // qty e note nao devem aparecer
    expect(keys).not.toContain('qty');
    expect(keys).not.toContain('note');
  });

  it('Test 4 — DEFAULT VALUES com values vazio', async () => {
    const before = await countT('public.defaults_only');
    expect(before).toBe(0);

    const result = (await insertRow.handler({
      table: 'defaults_only',
      values: {},
      confirm: true,
    })) as ExecutedOutput;

    expect(result.mode).toBe('executed');
    expect(result.sql).toContain('DEFAULT VALUES');
    expect(result.affectedRows).toBe(1);

    const after = await countT('public.defaults_only');
    expect(after).toBe(before + 1);
  });

  it('Test 5 — warning NOT NULL ausente (stop condition #5 — COUNT idempotente)', async () => {
    const before = await countT('public.items');

    const result = (await insertRow.handler({
      table: 'items',
      values: { qty: 5 }, // name e NOT NULL sem default — ausente
      confirm: false,
    })) as PreviewOutput;

    expect(result.mode).toBe('preview');
    expect(Array.isArray(result.warnings)).toBe(true);
    expect(result.warnings.length).toBeGreaterThan(0);

    const nameWarning = result.warnings.find((w) => w.includes('name'));
    expect(nameWarning).toBeDefined();
    expect(nameWarning).toContain('NOT NULL');

    // PROVA CRITICA: banco idempotente (stop condition #1)
    const after = await countT('public.items');
    expect(after).toBe(before);
  });

  it('Test 6 — FK violation rejeita com CONSTRAINT_VIOLATION + pgCode 23503', async () => {
    let caught: unknown;
    try {
      await insertRow.handler({
        table: 'children',
        values: { items_id: 999 }, // FK invalida — nenhum items com id=999
        confirm: true,
      });
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(McpError);
    const err = caught as McpError;
    expect((err.data as Record<string, unknown>).code).toBe('CONSTRAINT_VIOLATION');
    expect((err.data as Record<string, unknown>).pgCode).toBe('23503');
  });

  it('Test 7 — tabela inexistente retorna TABLE_NOT_FOUND (via assertTableExists, stop condition #6)', async () => {
    let caught: unknown;
    try {
      await insertRow.handler({
        table: 'no_such_table_xyz',
        values: { name: 'x' },
        confirm: true,
      });
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(McpError);
    const err = caught as McpError;
    expect((err.data as Record<string, unknown>).code).toBe('TABLE_NOT_FOUND');
  });
});
