import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, type PgHandle } from '../../helpers/postgres.js';
import { closePool } from '../../../src/db/pool.js';
import { tool as listTables } from '../../../src/tools/list-tables.js';
import { query } from '../../../src/db/query.js';

let handle: PgHandle;

beforeAll(async () => {
  handle = await startPg('16');
  process.env.DATABASE_URL = handle.url;
  process.env.STATEMENT_TIMEOUT_MS = '15000';
  process.env.POOL_MAX = '5';
  await query('CREATE TABLE public.users (id int PRIMARY KEY, name text)');
  await query('CREATE TABLE public.orders (id int PRIMARY KEY)');
  await query('CREATE VIEW public.user_count_view AS SELECT count(*) FROM public.users');
  await query('CREATE MATERIALIZED VIEW public.users_mv AS SELECT * FROM public.users');
  await query('CREATE SCHEMA empty_schema');
});

afterAll(async () => {
  await closePool();
  if (handle) await handle.stop();
});

describe('list_tables tool', () => {
  it('lists base tables in public by default (no views)', async () => {
    const result = (await listTables.handler({})) as Array<{ name: string; type: string }>;
    const names = result.map((t) => t.name);
    expect(names).toContain('users');
    expect(names).toContain('orders');
    expect(names).not.toContain('user_count_view');
    expect(names).not.toContain('users_mv');
  });

  it('includes views and materialized views when include_views=true', async () => {
    const result = (await listTables.handler({ include_views: true })) as Array<{
      name: string;
      type: string;
    }>;
    const byName = Object.fromEntries(result.map((t) => [t.name, t.type]));
    expect(byName.user_count_view).toBe('view');
    expect(byName.users_mv).toBe('materialized_view');
    expect(byName.users).toBe('table');
  });

  it('returns empty array for empty schema', async () => {
    const result = await listTables.handler({ schema: 'empty_schema' });
    expect(result).toEqual([]);
  });

  it('returns empty array for non-existent schema', async () => {
    const result = await listTables.handler({ schema: 'no_such_schema_xyz' });
    expect(result).toEqual([]);
  });

  it('returns alphabetical order', async () => {
    const result = (await listTables.handler({})) as Array<{ name: string }>;
    const names = result.map((t) => t.name);
    expect(names).toEqual([...names].sort());
  });

  it('rowEstimate is a non-negative number', async () => {
    const result = (await listTables.handler({})) as Array<{ rowEstimate: number }>;
    for (const t of result) {
      expect(typeof t.rowEstimate).toBe('number');
      expect(t.rowEstimate).toBeGreaterThanOrEqual(0);
    }
  });

  it('latency <500ms for ~50 tables', async () => {
    await query('CREATE SCHEMA perf_test');
    for (let i = 0; i < 50; i++) {
      const padded = String(i).padStart(2, '0');
      await query(`CREATE TABLE perf_test.t_${padded} (id int)`);
    }
    const start = Date.now();
    const result = (await listTables.handler({ schema: 'perf_test' })) as Array<{
      name: string;
    }>;
    const elapsed = Date.now() - start;
    expect(result.length).toBe(50);
    expect(elapsed).toBeLessThan(500);
  });
});
