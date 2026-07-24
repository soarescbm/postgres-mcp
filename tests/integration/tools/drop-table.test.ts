import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { startPg, type PgHandle } from '../../helpers/postgres.js';
import { closePool } from '../../../src/db/pool.js';
import { query } from '../../../src/db/query.js';
import { tool as dropTable } from '../../../src/tools/drop-table.js';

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

async function tableExists(schema: string, name: string): Promise<boolean> {
  const r = await query<{ count: string }>(
    `SELECT count(*)::text AS count
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = $1 AND c.relname = $2 AND c.relkind = 'r'`,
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
  await query(`
    DROP MATERIALIZED VIEW IF EXISTS public.dependent_mv;
    DROP VIEW IF EXISTS public.dependent_v;
    DROP TABLE IF EXISTS public.children_t, public.parents_t, public.standalone_t, public.with_view_t CASCADE;

    CREATE TABLE public.parents_t (id serial PRIMARY KEY);
    CREATE TABLE public.children_t (id serial PRIMARY KEY, parent_id int NOT NULL REFERENCES public.parents_t(id));
    CREATE TABLE public.standalone_t (id serial PRIMARY KEY, name text);
    CREATE TABLE public.with_view_t (id serial PRIMARY KEY, val text);
    CREATE VIEW public.dependent_v AS SELECT id, upper(val) AS upval FROM public.with_view_t;
  `);
});

describe('drop_table tool', () => {
  it('Test 1 — drop simples: remove tabela sem dependencias', async () => {
    const existsBefore = await tableExists('public', 'standalone_t');
    expect(existsBefore).toBe(true);

    const result = (await dropTable.handler({
      table: 'standalone_t',
      confirm: true,
    })) as ExecutedOutput;

    expect(result.mode).toBe('executed');
    expect(result.sql).toContain('DROP TABLE');
    expect(result.sql).toContain('"public"."standalone_t"');

    const existsAfter = await tableExists('public', 'standalone_t');
    expect(existsAfter).toBe(false);
  });

  it('Test 2 — preview NAO remove tabela (stop #3: defense-in-depth)', async () => {
    const existsBefore = await tableExists('public', 'standalone_t');
    expect(existsBefore).toBe(true);

    const result = (await dropTable.handler({
      table: 'standalone_t',
      confirm: false,
    })) as PreviewOutput;

    expect(result.mode).toBe('preview');
    expect(result.sql).toContain('DROP TABLE');
    expect(result.estimatedRows).toBe(0);
    expect(Array.isArray(result.warnings)).toBe(true);

    // PROVA CRITICA: tabela NAO foi removida (stop condition #3)
    const existsAfter = await tableExists('public', 'standalone_t');
    expect(existsAfter).toBe(true);
  });

  it('Test 3 — drop com FK + cascade: remove tabela pai, FK da filha removida (CASCADE)', async () => {
    const parentsExistsBefore = await tableExists('public', 'parents_t');
    const childrenExistsBefore = await tableExists('public', 'children_t');
    expect(parentsExistsBefore).toBe(true);
    expect(childrenExistsBefore).toBe(true);

    const result = (await dropTable.handler({
      table: 'parents_t',
      cascade: true,
      confirm: true,
    })) as ExecutedOutput;

    expect(result.mode).toBe('executed');
    expect(result.sql).toContain('CASCADE');

    // Postgres CASCADE em DROP TABLE remove a tabela pai e as FK constraints que
    // referenciam ela, mas NAO remove as tabelas filhas
    const parentsExistsAfter = await tableExists('public', 'parents_t');
    expect(parentsExistsAfter).toBe(false);

    // children_t ainda existe (Postgres nao remove a tabela filha, so a FK constraint)
    const childrenExistsAfter = await tableExists('public', 'children_t');
    expect(childrenExistsAfter).toBe(true);

    // Verificar que a FK foi removida (children_t nao tem mais FK apontando para parents_t)
    const fkCount = await query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM pg_constraint c
         JOIN pg_class t ON t.oid = c.conrelid
         JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = 'public'
          AND t.relname = 'children_t'
          AND c.contype = 'f'`,
      [],
    );
    expect(Number(fkCount.rows[0]!.count)).toBe(0);
  });

  it('Test 4 — drop com FK sem cascade: erro no execute (dependent_objects_still_exist)', async () => {
    await expect(
      dropTable.handler({
        table: 'parents_t',
        cascade: false,
        confirm: true,
      }),
    ).rejects.toSatisfy((err: unknown) => {
      if (!(err instanceof Error)) return false;
      const msg = err.message.toLowerCase();
      // Postgres lanca 2BP01 (dependent_objects_still_exist) — aceitar variantes de mensagem
      return (
        msg.includes('depend') ||
        msg.includes('constraint') ||
        msg.includes('2bp01') ||
        msg.includes('foreign key') ||
        msg.includes('children_t')
      );
    });
  });

  it('Test 5 — preview lista view dependente e emite warning de falha sem cascade (stop #4)', async () => {
    const result = (await dropTable.handler({
      table: 'with_view_t',
      cascade: false,
      confirm: false,
    })) as PreviewOutput;

    expect(result.mode).toBe('preview');

    // PROVA CRITICA (stop #4): warning menciona a view dependente
    const hasViewWarning = result.warnings.some((w) => w.includes('dependent_v'));
    expect(hasViewWarning).toBe(true);

    // Warning de que DROP vai falhar sem cascade
    const hasFailWarning = result.warnings.some((w) => w.includes('DROP will fail'));
    expect(hasFailWarning).toBe(true);

    // Tabela ainda existe (preview nao muta)
    const stillExists = await tableExists('public', 'with_view_t');
    expect(stillExists).toBe(true);
  });

  it('Test 6 — if_exists no-op: tabela inexistente nao lanca erro', async () => {
    const result = (await dropTable.handler({
      table: 'no_such_table_xyz',
      if_exists: true,
      confirm: true,
    })) as ExecutedOutput;

    expect(result.mode).toBe('executed');
    expect(result.sql).toContain('IF EXISTS');
    expect(result.sql).toContain('"public"."no_such_table_xyz"');
  });

  it('Test 7 — preview com FK warning + cascade=true: sem aviso "DROP will fail"', async () => {
    const result = (await dropTable.handler({
      table: 'parents_t',
      cascade: true,
      confirm: false,
    })) as PreviewOutput;

    expect(result.mode).toBe('preview');

    // Warning de FK presente (tabela tem children_t apontando para ela)
    const hasFkWarning = result.warnings.some((w) => w.includes('FK from'));
    expect(hasFkWarning).toBe(true);

    // COM cascade=true, NAO deve ter o aviso de falha
    const hasFailWarning = result.warnings.some((w) => w.includes('DROP will fail'));
    expect(hasFailWarning).toBe(false);

    // Tabela ainda existe (preview nao muta)
    const stillExists = await tableExists('public', 'parents_t');
    expect(stillExists).toBe(true);
  });

  it('Test 8 — tabela inexistente sem if_exists: lanca TABLE_NOT_FOUND', async () => {
    await expect(
      dropTable.handler({
        table: 'table_that_does_not_exist_at_all',
        confirm: true,
      }),
    ).rejects.toSatisfy((err: unknown) => {
      if (!(err instanceof Error)) return false;
      const data = (err as { data?: { code?: string } }).data;
      return (
        data?.code === 'TABLE_NOT_FOUND' ||
        err.message.includes('Tabela nao encontrada') ||
        err.message.toLowerCase().includes('not found')
      );
    });
  });
});
