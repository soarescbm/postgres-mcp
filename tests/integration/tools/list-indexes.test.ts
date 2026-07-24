import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, type PgHandle } from '../../helpers/postgres.js';
import { closePool } from '../../../src/db/pool.js';
import { tool as listIndexes } from '../../../src/tools/list-indexes.js';
import { query } from '../../../src/db/query.js';

let handle: PgHandle;

beforeAll(async () => {
  handle = await startPg('16');
  process.env.DATABASE_URL = handle.url;
  process.env.STATEMENT_TIMEOUT_MS = '5000';
  process.env.POOL_MAX = '5';
  await query(
    'CREATE TABLE public.products (id serial PRIMARY KEY, sku text, name text, category text)',
  );
  await query('CREATE INDEX idx_products_sku ON public.products (sku)');
  await query('CREATE UNIQUE INDEX uniq_products_sku_cat ON public.products (sku, category)');
  await query('CREATE INDEX idx_products_lower_sku ON public.products (lower(sku))');
  await query('CREATE TABLE public.orders (id serial PRIMARY KEY, user_id int)');
  await query('CREATE INDEX idx_orders_user ON public.orders (user_id)');
});

afterAll(async () => {
  await closePool();
  if (handle) await handle.stop();
});

describe('list_indexes tool', () => {
  it('lists indexes in public schema', async () => {
    const result = (await listIndexes.handler({})) as Array<{
      name: string;
      table: string;
      unique: boolean;
      method: string;
    }>;
    const names = result.map((i) => i.name);
    expect(names).toContain('idx_products_sku');
    expect(names).toContain('uniq_products_sku_cat');
    expect(names).toContain('idx_orders_user');
  });

  it('detects unique indexes', async () => {
    const result = (await listIndexes.handler({})) as Array<{ name: string; unique: boolean }>;
    const uniq = result.find((i) => i.name === 'uniq_products_sku_cat');
    expect(uniq?.unique).toBe(true);
    const nonUniq = result.find((i) => i.name === 'idx_products_sku');
    expect(nonUniq?.unique).toBe(false);
  });

  it('returns composite columns in declared order', async () => {
    const result = (await listIndexes.handler({})) as Array<{
      name: string;
      columns: string[];
    }>;
    const composite = result.find((i) => i.name === 'uniq_products_sku_cat');
    expect(Array.isArray(composite?.columns)).toBe(true);
    expect(composite?.columns).toEqual(['sku', 'category']);
  });

  it('returns expression text for expression indexes', async () => {
    const result = (await listIndexes.handler({})) as Array<{
      name: string;
      columns: string[];
    }>;
    const expr = result.find((i) => i.name === 'idx_products_lower_sku');
    expect(Array.isArray(expr?.columns)).toBe(true);
    expect(expr?.columns).toHaveLength(1);
    expect(expr?.columns[0]).toMatch(/lower/i);
    expect(expr?.columns[0]).toMatch(/sku/);
  });

  it('filters by table', async () => {
    const result = (await listIndexes.handler({ table: 'orders' })) as Array<{ name: string }>;
    const names = result.map((i) => i.name);
    expect(names).toContain('idx_orders_user');
    expect(names).not.toContain('idx_products_sku');
  });

  it('reports btree as method by default', async () => {
    const result = (await listIndexes.handler({ table: 'orders' })) as Array<{
      method: string;
    }>;
    expect(result.every((i) => i.method === 'btree')).toBe(true);
  });

  it('returns empty array for schema without indexes', async () => {
    await query('CREATE SCHEMA no_idx');
    const result = await listIndexes.handler({ schema: 'no_idx' });
    expect(result).toEqual([]);
  });
});
