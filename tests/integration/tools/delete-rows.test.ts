import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { McpError } from '@modelcontextprotocol/sdk/types.js';
import { startPg, type PgHandle } from '../../helpers/postgres.js';
import { closePool } from '../../../src/db/pool.js';
import { query } from '../../../src/db/query.js';
import { tool as deleteRows } from '../../../src/tools/delete-rows.js';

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
    CREATE TABLE public.parents (
      id serial PRIMARY KEY
    )
  `);
  await query(`
    CREATE TABLE public.children (
      id        serial PRIMARY KEY,
      parent_id int NOT NULL REFERENCES public.parents(id) ON DELETE CASCADE
    )
  `);
  await query(`
    CREATE TABLE public.restrict_refs (
      id        serial PRIMARY KEY,
      parent_id int NOT NULL REFERENCES public.parents(id) ON DELETE RESTRICT
    )
  `);
  await query(`
    CREATE TABLE public.orphan_table (
      id   serial PRIMARY KEY,
      name text
    )
  `);
}, 60_000);

afterAll(async () => {
  await closePool();
  if (handle) await handle.stop();
});

beforeEach(async () => {
  await query(
    'TRUNCATE public.restrict_refs, public.children, public.parents, public.orphan_table RESTART IDENTITY CASCADE',
  );
  // 5 parents
  await query('INSERT INTO public.parents DEFAULT VALUES'); // id=1
  await query('INSERT INTO public.parents DEFAULT VALUES'); // id=2
  await query('INSERT INTO public.parents DEFAULT VALUES'); // id=3
  await query('INSERT INTO public.parents DEFAULT VALUES'); // id=4
  await query('INSERT INTO public.parents DEFAULT VALUES'); // id=5
  // 3 children referenciando parents 1, 1, 2
  await query("INSERT INTO public.children (parent_id) VALUES (1), (1), (2)");
  // 1 restrict_ref referenciando parent_id=3
  await query("INSERT INTO public.restrict_refs (parent_id) VALUES (3)");
  // 4 orphan rows: 2 com name='a', 1 com name='b', 1 com name='c'
  await query("INSERT INTO public.orphan_table (name) VALUES ('a'), ('a'), ('b'), ('c')");
});

async function countT(table: string): Promise<number> {
  const r = await query<{ count: string }>(`SELECT count(*)::text AS count FROM ${table}`);
  return Number(r.rows[0]!.count);
}

describe('delete_rows tool', () => {
  it('Test 1 — happy path: DELETE 1 row sem FK, COUNT reflete -1', async () => {
    const before = await countT('public.orphan_table');
    expect(before).toBe(4);

    const result = (await deleteRows.handler({
      table: 'orphan_table',
      where: { id: 1 },
      confirm: true,
    })) as ExecutedOutput;

    expect(result.mode).toBe('executed');
    expect(result.affectedRows).toBe(1);

    const after = await countT('public.orphan_table');
    expect(after).toBe(before - 1);
    expect(after).toBe(3);
  });

  it('Test 2 — DELETE N rows via where seletivo, COUNT reflete -2', async () => {
    const before = await countT('public.orphan_table');
    expect(before).toBe(4);

    const result = (await deleteRows.handler({
      table: 'orphan_table',
      where: { name: 'a' },
      confirm: true,
    })) as ExecutedOutput;

    expect(result.mode).toBe('executed');
    expect(result.affectedRows).toBe(2);

    const after = await countT('public.orphan_table');
    expect(after).toBe(before - 2);
    expect(after).toBe(2);
  });

  it('Test 3 — preview NAO remove (defense-in-depth — COUNT idempotente)', async () => {
    const before = await countT('public.orphan_table');
    expect(before).toBe(4);

    const result = (await deleteRows.handler({
      table: 'orphan_table',
      where: { id: 1 },
      confirm: false,
    })) as PreviewOutput;

    expect(result.mode).toBe('preview');
    expect(result.estimatedRows).toBe(1);
    expect(Array.isArray(result.warnings)).toBe(true);

    // PROVA CRITICA: banco nao foi mutado (stop condition #1)
    const after = await countT('public.orphan_table');
    expect(after).toBe(before);
    expect(after).toBe(4);
  });

  it('Test 4 — where vazio rejeitado com "where must not be empty"', async () => {
    let caught: unknown;
    try {
      await deleteRows.handler({
        table: 'orphan_table',
        where: {},
        confirm: true,
      });
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeDefined();
    // ZodError — mensagem contem 'where must not be empty'
    const errMsg = String(caught instanceof Error ? caught.message : caught);
    expect(errMsg).toContain('where must not be empty');
  });

  it('Test 5 — FK warnings em preview quando outras tabelas apontam para a tabela (D53)', async () => {
    const result = (await deleteRows.handler({
      table: 'parents',
      where: { id: 1 },
      confirm: false,
    })) as PreviewOutput;

    expect(result.mode).toBe('preview');
    expect(Array.isArray(result.warnings)).toBe(true);
    // children e restrict_refs apontam para parents — ambas devem aparecer nos warnings
    expect(result.warnings.some((w) => w.includes('children'))).toBe(true);
    expect(result.warnings.some((w) => w.includes('restrict_refs'))).toBe(true);
    expect(result.warnings.length).toBeGreaterThanOrEqual(2);
  });

  it('Test 6 — CASCADE visivel: delete em parent remove filhos via ON DELETE CASCADE', async () => {
    const parentsBefore = await countT('public.parents');
    const childrenBefore = await countT('public.children');
    expect(parentsBefore).toBe(5);
    expect(childrenBefore).toBe(3); // 2 de parent_id=1, 1 de parent_id=2

    const result = (await deleteRows.handler({
      table: 'parents',
      where: { id: 1 },
      confirm: true,
    })) as ExecutedOutput;

    expect(result.mode).toBe('executed');
    expect(result.affectedRows).toBe(1); // apenas o parent direto

    const parentsAfter = await countT('public.parents');
    const childrenAfter = await countT('public.children');
    expect(parentsAfter).toBe(parentsBefore - 1); // 4
    expect(childrenAfter).toBe(childrenBefore - 2); // 1 (cascade removeu os 2 filhos de parent_id=1)
    expect(childrenAfter).toBe(1);
  });

  it('rejeita TABLE_NOT_FOUND quando tabela nao existe', async () => {
    let caught: unknown;
    try {
      await deleteRows.handler({
        table: 'no_such_table_xyz_delete',
        where: { id: 1 },
        confirm: true,
      });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(McpError);
    expect((caught as McpError).data).toMatchObject({ code: 'TABLE_NOT_FOUND' });
  });

  it('Test 7 — FK RESTRICT violation: rejeita com CONSTRAINT_VIOLATION + pgCode 23503', async () => {
    let caught: unknown;
    try {
      // restrict_refs aponta para parent_id=3 com ON DELETE RESTRICT
      await deleteRows.handler({
        table: 'parents',
        where: { id: 3 },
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
});
