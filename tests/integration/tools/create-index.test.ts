import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { startPg, type PgHandle } from '../../helpers/postgres.js';
import { closePool } from '../../../src/db/pool.js';
import { query } from '../../../src/db/query.js';
import { tool as createIndex } from '../../../src/tools/create-index.js';

type PreviewOutput = {
  mode: 'preview';
  sql: string;
  estimatedRows: number;
  warnings: string[];
};

type ExecutedOutput = {
  mode: 'executed';
  sql: string;
  affectedRows: number;
  durationMs: number;
  result?: unknown[];
};

let handle: PgHandle;

async function indexExists(schema: string, name: string): Promise<boolean> {
  const r = await query<{ count: string }>(
    `SELECT count(*)::text AS count FROM pg_class c
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = $1 AND c.relname = $2 AND c.relkind = 'i'`,
    [schema, name],
  );
  return Number(r.rows[0]!.count) > 0;
}

beforeAll(async () => {
  handle = await startPg('16');
  process.env.DATABASE_URL = handle.url;
  process.env.STATEMENT_TIMEOUT_MS = '5000';
  process.env.POOL_MAX = '5';
}, 60_000);

afterAll(async () => {
  await closePool();
  if (handle) await handle.stop();
});

beforeEach(async () => {
  await query('DROP TABLE IF EXISTS public.idx_target CASCADE');
  await query(
    'CREATE TABLE public.idx_target (id serial PRIMARY KEY, name text, email text, category text)',
  );
});

describe('create_index tool', () => {
  it('Test 1 — index simples: cria index com auto-name em coluna unica', async () => {
    const result = (await createIndex.handler({
      table: 'idx_target',
      columns: ['name'],
      confirm: true,
    })) as ExecutedOutput;

    expect(result.mode).toBe('executed');
    expect(result.affectedRows).toBe(0);
    expect(result.sql).toContain('CREATE INDEX');
    expect(result.sql).toContain('"public"."idx_target"');

    // Auto-name: idx_<table>_<col>
    const exists = await indexExists('public', 'idx_idx_target_name');
    expect(exists).toBe(true);
  });

  it('Test 2 — preview NAO cria index (stop #3: defense-in-depth)', async () => {
    const existsBefore = await indexExists('public', 'idx_idx_target_email');
    expect(existsBefore).toBe(false);

    const result = (await createIndex.handler({
      table: 'idx_target',
      columns: ['email'],
      confirm: false,
    })) as PreviewOutput;

    expect(result.mode).toBe('preview');
    expect(result.sql).toContain('CREATE INDEX');
    expect(result.estimatedRows).toBe(0);
    expect(Array.isArray(result.warnings)).toBe(true);

    // PROVA CRITICA: index NAO foi criado (stop condition #3)
    const existsAfter = await indexExists('public', 'idx_idx_target_email');
    expect(existsAfter).toBe(false);
  });

  it('Test 3 — UNIQUE: cria index unique com nome personalizado', async () => {
    const result = (await createIndex.handler({
      table: 'idx_target',
      columns: ['email'],
      unique: true,
      name: 'uniq_email',
      confirm: true,
    })) as ExecutedOutput;

    expect(result.mode).toBe('executed');
    expect(result.sql).toContain('UNIQUE INDEX');
    expect(result.sql).toContain('"uniq_email"');

    const exists = await indexExists('public', 'uniq_email');
    expect(exists).toBe(true);

    // Verificar que o index e realmente UNIQUE via pg_index
    const r = await query<{ indisunique: boolean }>(
      `SELECT i.indisunique
       FROM pg_index i
       JOIN pg_class c ON c.oid = i.indexrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname = 'uniq_email'`,
    );
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]!.indisunique).toBe(true);
  });

  it('Test 4 — composto: preserva ordem das colunas (category, name)', async () => {
    const result = (await createIndex.handler({
      table: 'idx_target',
      columns: ['category', 'name'],
      name: 'composite_idx',
      confirm: true,
    })) as ExecutedOutput;

    expect(result.mode).toBe('executed');

    const exists = await indexExists('public', 'composite_idx');
    expect(exists).toBe(true);

    // Verificar ordem das colunas via pg_get_indexdef
    const r = await query<{ indexdef: string }>(
      `SELECT pg_get_indexdef('composite_idx'::regclass) AS indexdef`,
    );
    expect(r.rows).toHaveLength(1);
    const indexDef = r.rows[0]!.indexdef;

    // A ordem deve ser category, name (nao invertida)
    const catPos = indexDef.indexOf('category');
    const namePos = indexDef.indexOf('name');
    expect(catPos).toBeGreaterThan(-1);
    expect(namePos).toBeGreaterThan(-1);
    expect(catPos).toBeLessThan(namePos);
  });

  it('Test 5 — auto-name composto: idx_idx_target_email_category', async () => {
    const result = (await createIndex.handler({
      table: 'idx_target',
      columns: ['email', 'category'],
      confirm: true,
    })) as ExecutedOutput;

    expect(result.mode).toBe('executed');

    // Auto-name esperado: idx_<table>_<col1>_<col2>
    const expectedName = 'idx_idx_target_email_category';
    const exists = await indexExists('public', expectedName);
    expect(exists).toBe(true);

    expect(result.sql).toContain(`"${expectedName}"`);
  });

  it('Test 6 — tabela inexistente: rejeita com TABLE_NOT_FOUND', async () => {
    await expect(
      createIndex.handler({
        table: 'no_such_table',
        columns: ['x'],
        confirm: true,
      }),
    ).rejects.toMatchObject({
      data: { code: 'TABLE_NOT_FOUND' },
    });
  });
});
