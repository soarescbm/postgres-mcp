import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { startPg, type PgHandle } from '../../helpers/postgres.js';
import { closePool } from '../../../src/db/pool.js';
import { query } from '../../../src/db/query.js';
import { tool as alterTable } from '../../../src/tools/alter-table.js';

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
}, 60_000);

afterAll(async () => {
  await closePool();
  if (handle) await handle.stop();
});

beforeEach(async () => {
  await query('DROP TABLE IF EXISTS public.alterable_children, public.alterable CASCADE');
  await query(`
    CREATE TABLE public.alterable (
      id     serial PRIMARY KEY,
      name   text NOT NULL,
      status text DEFAULT 'active'
    )
  `);
  await query(`
    CREATE TABLE public.alterable_children (
      id        serial PRIMARY KEY,
      parent_id int NOT NULL REFERENCES public.alterable(id)
    )
  `);
});

async function getColumn(
  table: string,
  col: string,
): Promise<{ type: string; nullable: boolean; default: string | null } | null> {
  const r = await query<{ type: string; nullable: boolean; default: string | null }>(
    `SELECT format_type(a.atttypid, a.atttypmod) AS type,
            NOT a.attnotnull AS nullable,
            pg_get_expr(d.adbin, d.adrelid) AS default
       FROM pg_attribute a
       LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE a.attrelid = $1::regclass AND a.attname = $2 AND a.attnum > 0 AND NOT a.attisdropped
      LIMIT 1`,
    [`public.${table}`, col],
  );
  return r.rows[0] ?? null;
}

describe('alter_table tool', () => {
  it('Test 1 — add_column simples: coluna texto nullable sem default', async () => {
    const result = (await alterTable.handler({
      table: 'alterable',
      action: { type: 'add_column', column: 'extra', data_type: 'text' },
      confirm: true,
    })) as ExecutedOutput;

    expect(result.mode).toBe('executed');

    const col = await getColumn('alterable', 'extra');
    expect(col).not.toBeNull();
    expect(col!.type).toBe('text');
    expect(col!.nullable).toBe(true);
    expect(col!.default).toBeNull();
  });

  it('Test 2 — add_column com NOT NULL e default: integer 0', async () => {
    const result = (await alterTable.handler({
      table: 'alterable',
      action: { type: 'add_column', column: 'count', data_type: 'integer', nullable: false, default: '0' },
      confirm: true,
    })) as ExecutedOutput;

    expect(result.mode).toBe('executed');

    const col = await getColumn('alterable', 'count');
    expect(col).not.toBeNull();
    expect(col!.type).toBe('integer');
    expect(col!.nullable).toBe(false);
    expect(col!.default).toBe('0');
  });

  it('Test 3 — drop_column: coluna removida do schema', async () => {
    // Verificar que coluna existe antes
    const before = await getColumn('alterable', 'status');
    expect(before).not.toBeNull();

    const result = (await alterTable.handler({
      table: 'alterable',
      action: { type: 'drop_column', column: 'status' },
      confirm: true,
    })) as ExecutedOutput;

    expect(result.mode).toBe('executed');

    const after = await getColumn('alterable', 'status');
    expect(after).toBeNull();
  });

  it('Test 4 — drop_column cascade lista FKs em preview (defense-in-depth)', async () => {
    const result = (await alterTable.handler({
      table: 'alterable',
      action: { type: 'drop_column', column: 'id', cascade: true },
      confirm: false,
    })) as PreviewOutput;

    expect(result.mode).toBe('preview');
    expect(Array.isArray(result.warnings)).toBe(true);
    expect(result.warnings.length).toBeGreaterThan(0);

    // Deve mencionar alterable_children como FK afetada
    const hasChildrenWarning = result.warnings.some((w) => w.includes('alterable_children'));
    expect(hasChildrenWarning).toBe(true);

    // PROVA CRITICA: preview NAO alterou o schema
    const col = await getColumn('alterable', 'id');
    expect(col).not.toBeNull();
  });

  it('Test 5 — rename_column: coluna renomeada com sucesso', async () => {
    const result = (await alterTable.handler({
      table: 'alterable',
      action: { type: 'rename_column', from: 'name', to: 'full_name' },
      confirm: true,
    })) as ExecutedOutput;

    expect(result.mode).toBe('executed');

    const newCol = await getColumn('alterable', 'full_name');
    expect(newCol).not.toBeNull();

    const oldCol = await getColumn('alterable', 'name');
    expect(oldCol).toBeNull();
  });

  it("Test 6 — set_default com valor: default alterado para 'archived'", async () => {
    const result = (await alterTable.handler({
      table: 'alterable',
      action: { type: 'set_default', column: 'status', default: "'archived'" },
      confirm: true,
    })) as ExecutedOutput;

    expect(result.mode).toBe('executed');

    const col = await getColumn('alterable', 'status');
    expect(col).not.toBeNull();
    // Postgres armazena o default com cast: "'archived'::text"
    expect(col!.default).toMatch(/archived/);
  });

  it('Test 7 — set_default sem valor: DROP DEFAULT remove o default', async () => {
    // Primeiro verificar que status tem default 'active'
    const before = await getColumn('alterable', 'status');
    expect(before).not.toBeNull();
    expect(before!.default).not.toBeNull();

    const result = (await alterTable.handler({
      table: 'alterable',
      action: { type: 'set_default', column: 'status' },
      confirm: true,
    })) as ExecutedOutput;

    expect(result.mode).toBe('executed');

    const after = await getColumn('alterable', 'status');
    expect(after).not.toBeNull();
    expect(after!.default).toBeNull();
  });

  it('Test 8 — set_nullable false → true: coluna NOT NULL passa a aceitar null', async () => {
    // name e NOT NULL por definicao
    const before = await getColumn('alterable', 'name');
    expect(before).not.toBeNull();
    expect(before!.nullable).toBe(false);

    const result = (await alterTable.handler({
      table: 'alterable',
      action: { type: 'set_nullable', column: 'name', nullable: true },
      confirm: true,
    })) as ExecutedOutput;

    expect(result.mode).toBe('executed');

    const after = await getColumn('alterable', 'name');
    expect(after).not.toBeNull();
    expect(after!.nullable).toBe(true);
  });

  it('Test 9 — Preview NAO altera schema: add_column com confirm=false', async () => {
    const snapshot = await getColumn('alterable', 'preview_col');
    expect(snapshot).toBeNull();

    const result = (await alterTable.handler({
      table: 'alterable',
      action: { type: 'add_column', column: 'preview_col', data_type: 'text' },
      confirm: false,
    })) as PreviewOutput;

    expect(result.mode).toBe('preview');

    // PROVA CRITICA: coluna NAO foi criada
    const after = await getColumn('alterable', 'preview_col');
    expect(after).toBeNull();
  });

  it('Test 10 — Preview NAO altera schema: rename_column com confirm=false', async () => {
    const before = await getColumn('alterable', 'name');
    expect(before).not.toBeNull();

    const result = (await alterTable.handler({
      table: 'alterable',
      action: { type: 'rename_column', from: 'name', to: 'ghost_name' },
      confirm: false,
    })) as PreviewOutput;

    expect(result.mode).toBe('preview');

    // PROVA CRITICA: schema inalterado
    const nameStillExists = await getColumn('alterable', 'name');
    expect(nameStillExists).not.toBeNull();

    const ghostShouldNotExist = await getColumn('alterable', 'ghost_name');
    expect(ghostShouldNotExist).toBeNull();
  });

  it('Test 11 — Preview NAO altera schema: set_default com confirm=false', async () => {
    const before = await getColumn('alterable', 'status');
    expect(before).not.toBeNull();
    const defaultBefore = before!.default;

    const result = (await alterTable.handler({
      table: 'alterable',
      action: { type: 'set_default', column: 'status', default: "'never_applied'" },
      confirm: false,
    })) as PreviewOutput;

    expect(result.mode).toBe('preview');

    // PROVA CRITICA: default nao foi alterado
    const after = await getColumn('alterable', 'status');
    expect(after!.default).toBe(defaultBefore);
  });

  it('Test 12 — discriminatedUnion rejeita action invalida automaticamente', async () => {
    let caught: unknown;
    try {
      await alterTable.handler({
        table: 'alterable',
        action: { type: 'bogus_action', column: 'x' },
        confirm: false,
      });
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeDefined();
    // Zod deve rejeitar action com type invalido
    const err = caught as Error;
    expect(err.message).toBeDefined();
  });
});
