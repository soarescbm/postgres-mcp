import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { startPg, type PgHandle } from '../../helpers/postgres.js';
import { closePool } from '../../../src/db/pool.js';
import { query } from '../../../src/db/query.js';
import { tool as dropIndex } from '../../../src/tools/drop-index.js';
import { McpError } from '@modelcontextprotocol/sdk/types.js';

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
  await query('DROP TABLE IF EXISTS public.idx_drop_target CASCADE');
  await query(`
    CREATE TABLE public.idx_drop_target (
      id    serial PRIMARY KEY,
      name  text,
      email text UNIQUE
    )
  `);
  await query(
    'CREATE INDEX idx_idx_drop_target_name ON public.idx_drop_target (name)',
  );
});

/**
 * Verifica se um indice existe em pg_class com relkind='i'.
 */
async function indexExists(schema: string, name: string): Promise<boolean> {
  const r = await query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1
         FROM pg_catalog.pg_class c
         JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = $1
          AND c.relname = $2
          AND c.relkind = 'i'
     ) AS exists`,
    [schema, name],
  );
  return r.rows[0]?.exists ?? false;
}

describe('drop_index tool', () => {
  it('Test 1 — Drop normal: indice regular e removido com confirm=true', async () => {
    // Verificar que o indice existe antes
    expect(await indexExists('public', 'idx_idx_drop_target_name')).toBe(true);

    const result = (await dropIndex.handler({
      name: 'idx_idx_drop_target_name',
      confirm: true,
    })) as ExecutedOutput;

    expect(result.mode).toBe('executed');
    expect(result.affectedRows).toBe(0);

    // PROVA: indice foi removido
    expect(await indexExists('public', 'idx_idx_drop_target_name')).toBe(false);
  });

  it('Test 2 — Preview NAO remove indice: confirm=false nao executa DROP', async () => {
    // Verificar que o indice existe antes
    expect(await indexExists('public', 'idx_idx_drop_target_name')).toBe(true);

    const result = (await dropIndex.handler({
      name: 'idx_idx_drop_target_name',
      confirm: false,
    })) as PreviewOutput;

    expect(result.mode).toBe('preview');
    // Indice regular nao deve gerar warnings
    expect(result.warnings).toEqual([]);
    expect(result.estimatedRows).toBe(0);

    // PROVA CRITICA (stop #3): indice NAO foi removido
    expect(await indexExists('public', 'idx_idx_drop_target_name')).toBe(true);
  });

  it('Test 3 — if_exists no-op: indice inexistente nao lanca erro', async () => {
    const result = (await dropIndex.handler({
      name: 'no_such_idx_xyz',
      if_exists: true,
      confirm: true,
    })) as ExecutedOutput;

    expect(result.mode).toBe('executed');
    expect(result.affectedRows).toBe(0);
  });

  it('Test 4a — Preview PK index emite warning sobre PRIMARY KEY', async () => {
    const result = (await dropIndex.handler({
      name: 'idx_drop_target_pkey',
      confirm: false,
    })) as PreviewOutput;

    expect(result.mode).toBe('preview');

    // PROVA: warning deve mencionar PRIMARY KEY
    const hasPkWarning = result.warnings.some((w) => w.includes('PRIMARY KEY'));
    expect(hasPkWarning).toBe(true);

    // PROVA CRITICA (stop #3): PK index continua existindo
    expect(await indexExists('public', 'idx_drop_target_pkey')).toBe(true);
  });

  it('Test 4b — Execute DROP no PK index rejeita com erro Postgres', async () => {
    let caught: unknown;
    try {
      await dropIndex.handler({
        name: 'idx_drop_target_pkey',
        confirm: true,
      });
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeDefined();
    expect(caught).toBeInstanceOf(McpError);

    const err = caught as McpError;
    // Postgres rejeita DROP INDEX em PK constraint com 2BP01 (dependent_objects_still_exist)
    // mapeado para CONSTRAINT_VIOLATION
    const data = err.data as Record<string, unknown> | undefined;
    expect(data?.pgCode).toBe('2BP01');
    expect(data?.code).toBe('CONSTRAINT_VIOLATION');
  });

  it('Test 5 — Preview UNIQUE constraint index emite warning sobre UNIQUE', async () => {
    const result = (await dropIndex.handler({
      name: 'idx_drop_target_email_key',
      confirm: false,
    })) as PreviewOutput;

    expect(result.mode).toBe('preview');

    // PROVA: warning deve mencionar UNIQUE
    const hasUniqueWarning = result.warnings.some((w) => w.includes('UNIQUE'));
    expect(hasUniqueWarning).toBe(true);

    // PROVA CRITICA (stop #3): UNIQUE index continua existindo
    expect(await indexExists('public', 'idx_drop_target_email_key')).toBe(true);
  });

  it('Test 6 — Indice inexistente sem if_exists lanca INDEX_NOT_FOUND', async () => {
    let caught: unknown;
    try {
      await dropIndex.handler({
        name: 'no_such_xyz',
        confirm: true,
      });
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeDefined();
    expect(caught).toBeInstanceOf(McpError);

    const err = caught as McpError;
    const data = err.data as Record<string, unknown> | undefined;
    expect(data?.code).toBe('INDEX_NOT_FOUND');
  });
});
