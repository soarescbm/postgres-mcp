import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { McpError } from '@modelcontextprotocol/sdk/types.js';
import { startPg, type PgHandle } from '../../helpers/postgres.js';
import { closePool } from '../../../src/db/pool.js';
import { tool as listConstraints } from '../../../src/tools/list-constraints.js';
import { query } from '../../../src/db/query.js';

let handle: PgHandle;

beforeAll(async () => {
  handle = await startPg('16');
  process.env.DATABASE_URL = handle.url;
  process.env.STATEMENT_TIMEOUT_MS = '5000';
  process.env.POOL_MAX = '5';
  await query(`
    CREATE TABLE public.parents (
      id serial PRIMARY KEY,
      code text UNIQUE
    )
  `);
  await query(`
    CREATE TABLE public.children (
      id serial PRIMARY KEY,
      parent_id int REFERENCES public.parents(id) ON DELETE CASCADE,
      age int CHECK (age >= 0)
    )
  `);
  await query(`
    CREATE TABLE public.composite (
      a int,
      b int,
      PRIMARY KEY (a, b)
    )
  `);
});

afterAll(async () => {
  await closePool();
  if (handle) await handle.stop();
});

describe('list_constraints tool', () => {
  it('returns PRIMARY KEY for a simple table', async () => {
    const result = (await listConstraints.handler({ table: 'parents' })) as Array<{
      name: string;
      type: string;
      columns: string[];
    }>;
    const pk = result.find((c) => c.type === 'PRIMARY KEY');
    expect(pk).toBeDefined();
    expect(pk?.columns).toEqual(['id']);
  });

  it('returns UNIQUE constraint', async () => {
    const result = (await listConstraints.handler({ table: 'parents' })) as Array<{
      type: string;
      columns: string[];
    }>;
    const uniq = result.find((c) => c.type === 'UNIQUE');
    expect(uniq).toBeDefined();
    expect(uniq?.columns).toEqual(['code']);
  });

  it('returns FOREIGN KEY constraint', async () => {
    const result = (await listConstraints.handler({ table: 'children' })) as Array<{
      type: string;
      columns: string[];
    }>;
    const fk = result.find((c) => c.type === 'FOREIGN KEY');
    expect(fk).toBeDefined();
    expect(fk?.columns).toEqual(['parent_id']);
  });

  it('returns CHECK constraint with definition', async () => {
    const result = (await listConstraints.handler({ table: 'children' })) as Array<{
      type: string;
      definition?: string;
    }>;
    const check = result.find((c) => c.type === 'CHECK');
    expect(check).toBeDefined();
    expect(check?.definition).toContain('CHECK');
    expect(check?.definition).toContain('age');
  });

  it('returns composite primary key columns in declared order', async () => {
    const result = (await listConstraints.handler({ table: 'composite' })) as Array<{
      type: string;
      columns: string[];
    }>;
    const pk = result.find((c) => c.type === 'PRIMARY KEY');
    expect(pk?.columns).toEqual(['a', 'b']);
  });

  it('throws TABLE_NOT_FOUND for non-existent table', async () => {
    let caught: unknown;
    try {
      await listConstraints.handler({ table: 'no_such_xyz' });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(McpError);
    expect((caught as McpError).data).toMatchObject({ code: 'TABLE_NOT_FOUND' });
  });
});
