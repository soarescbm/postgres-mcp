import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, type PgHandle } from '../../helpers/postgres.js';
import { closePool } from '../../../src/db/pool.js';
import { query } from '../../../src/db/query.js';
import { previewPlan, estimateAffected, listAffectedDependencies } from '../../../src/db/preview.js';

let handle: PgHandle;

beforeAll(async () => {
  handle = await startPg('16');
  process.env.DATABASE_URL = handle.url;
  process.env.STATEMENT_TIMEOUT_MS = '10000';
  process.env.POOL_MAX = '5';

  // Criar schema com FK para os testes
  await query(`
    CREATE TABLE public.parents (
      id SERIAL PRIMARY KEY
    )
  `, []);

  await query(`
    CREATE TABLE public.children (
      id      SERIAL PRIMARY KEY,
      parent_id INTEGER NOT NULL REFERENCES public.parents(id)
    )
  `, []);

  // Popular: 5 parents (ids 1..5), 3 children (parent_id: 1, 1, 2)
  await query(`INSERT INTO public.parents DEFAULT VALUES`, []);
  await query(`INSERT INTO public.parents DEFAULT VALUES`, []);
  await query(`INSERT INTO public.parents DEFAULT VALUES`, []);
  await query(`INSERT INTO public.parents DEFAULT VALUES`, []);
  await query(`INSERT INTO public.parents DEFAULT VALUES`, []);

  await query(`INSERT INTO public.children (parent_id) VALUES ($1)`, [1]);
  await query(`INSERT INTO public.children (parent_id) VALUES ($1)`, [1]);
  await query(`INSERT INTO public.children (parent_id) VALUES ($1)`, [2]);
});

afterAll(async () => {
  await closePool();
  if (handle) await handle.stop();
});

// ---------------------------------------------------------------------------
// previewPlan
// ---------------------------------------------------------------------------
describe('previewPlan', () => {
  it('retorna objeto de plano com chave Plan para SELECT simples', async () => {
    const plan = await previewPlan('SELECT * FROM public.parents', []);
    // EXPLAIN (FORMAT JSON) retorna array: [{Plan: {...}, ...}]
    expect(Array.isArray(plan)).toBe(true);
    const entries = plan as Array<{ Plan: object }>;
    expect(entries.length).toBeGreaterThan(0);
    expect(entries[0]).toHaveProperty('Plan');
    expect(typeof entries[0]!.Plan).toBe('object');
  });

  it('retorna em menos de 100ms (EXPLAIN nao executa pg_sleep)', async () => {
    const start = Date.now();
    const plan = await previewPlan('SELECT pg_sleep(10)', []);
    const elapsed = Date.now() - start;
    expect(elapsed).toBeLessThan(100);
    // Ainda deve retornar um plano valido
    expect(Array.isArray(plan)).toBe(true);
  });

  it('lanca erro quando SQL ja começa com EXPLAIN', async () => {
    await expect(
      previewPlan('EXPLAIN SELECT 1', []),
    ).rejects.toThrow('Pass raw SQL — previewPlan adds EXPLAIN automatically');
  });

  it('lanca erro quando SQL comeca com explain minusculo', async () => {
    await expect(
      previewPlan('explain select 1', []),
    ).rejects.toThrow('Pass raw SQL — previewPlan adds EXPLAIN automatically');
  });

  it('aceita query com parametros bindados', async () => {
    const plan = await previewPlan('SELECT * FROM public.parents WHERE id = $1', [1]);
    expect(Array.isArray(plan)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// estimateAffected
// ---------------------------------------------------------------------------
describe('estimateAffected', () => {
  it('retorna 5 sem WHERE (todos os rows de parents)', async () => {
    const count = await estimateAffected('public', 'parents', '', []);
    expect(count).toBe(5);
  });

  it('retorna 1 com WHERE id = $1 e param [1]', async () => {
    const count = await estimateAffected('public', 'parents', 'id = $1', [1]);
    expect(count).toBe(1);
  });

  it('retorna 0 quando WHERE nao casa nenhum row', async () => {
    const count = await estimateAffected('public', 'parents', 'id > $1', [100]);
    expect(count).toBe(0);
  });

  it('retorna numero (nao string) mesmo com bigint OID', async () => {
    const count = await estimateAffected('public', 'parents', '', []);
    expect(typeof count).toBe('number');
  });

  it('retorna 3 para children sem WHERE', async () => {
    const count = await estimateAffected('public', 'children', '', []);
    expect(count).toBe(3);
  });

  it('retorna 2 para children com parent_id = $1 e param [1]', async () => {
    const count = await estimateAffected('public', 'children', 'parent_id = $1', [1]);
    expect(count).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// listAffectedDependencies
// ---------------------------------------------------------------------------
describe('listAffectedDependencies', () => {
  it('retorna array com 1 entrada quando children tem FK para parents', async () => {
    const deps = await listAffectedDependencies('public', 'parents');
    expect(deps).toHaveLength(1);
  });

  it('entry de FK contem schema, table e constraintName corretos', async () => {
    const deps = await listAffectedDependencies('public', 'parents');
    const dep = deps[0]!;
    expect(dep.schema).toBe('public');
    expect(dep.table).toBe('children');
    expect(typeof dep.constraintName).toBe('string');
    expect(dep.constraintName.length).toBeGreaterThan(0);
  });

  it('retorna array vazio quando nenhuma tabela aponta para children', async () => {
    const deps = await listAffectedDependencies('public', 'children');
    expect(deps).toEqual([]);
  });

  it('retorna array vazio quando tabela nao existe', async () => {
    const deps = await listAffectedDependencies('public', 'no_such_table');
    expect(deps).toEqual([]);
  });

  it('retorna array vazio quando schema nao existe', async () => {
    const deps = await listAffectedDependencies('no_such_schema', 'parents');
    expect(deps).toEqual([]);
  });
});
