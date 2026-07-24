import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { McpError } from '@modelcontextprotocol/sdk/types.js';
import { startPg, type PgHandle } from '../../helpers/postgres.js';
import { closePool } from '../../../src/db/pool.js';
import { tool as describeTable } from '../../../src/tools/describe-table.js';
import { query } from '../../../src/db/query.js';

type DescribeOutput = {
  schema: string;
  name: string;
  columns: Array<{ name: string; type: string; nullable: boolean; default: string | null; position: number }>;
  primaryKey: string[];
  foreignKeys: Array<{
    name: string;
    columns: string[];
    references: { schema: string; table: string; columns: string[] };
    onDelete: string;
    onUpdate: string;
  }>;
  constraints: Array<{ name: string; type: string; definition?: string }>;
  indexes: Array<{ name: string; columns: string[]; unique: boolean; method: string }>;
};

let handle: PgHandle;

beforeAll(async () => {
  handle = await startPg('16');
  process.env.DATABASE_URL = handle.url;
  process.env.STATEMENT_TIMEOUT_MS = '10000';
  process.env.POOL_MAX = '5';

  await query(`
    CREATE TABLE public.parents (
      id serial PRIMARY KEY,
      code text NOT NULL UNIQUE,
      created_at timestamptz DEFAULT now()
    )
  `);

  await query(`
    CREATE TABLE public.children (
      id serial PRIMARY KEY,
      parent_id int REFERENCES public.parents(id) ON DELETE CASCADE,
      name text,
      age int CHECK (age >= 0)
    )
  `);
  await query('CREATE INDEX idx_children_parent ON public.children (parent_id)');
  await query('CREATE INDEX idx_children_name ON public.children (name)');

  await query(`
    CREATE TABLE public.composite_pk (
      a int,
      b int,
      data text,
      PRIMARY KEY (a, b)
    )
  `);

  await query(`
    CREATE TABLE public.composite_fk (
      x int,
      y int,
      FOREIGN KEY (x, y) REFERENCES public.composite_pk(a, b) ON DELETE SET NULL ON UPDATE NO ACTION
    )
  `);
});

afterAll(async () => {
  await closePool();
  if (handle) await handle.stop();
});

describe('describe_table tool', () => {
  it('returns columns with formatted types and defaults', async () => {
    const result = (await describeTable.handler({ table: 'parents' })) as DescribeOutput;
    expect(result.schema).toBe('public');
    expect(result.name).toBe('parents');
    const colsByName = Object.fromEntries(result.columns.map((c) => [c.name, c]));
    expect(colsByName.id?.type).toBe('integer');
    expect(colsByName.code?.type).toBe('text');
    expect(colsByName.code?.nullable).toBe(false);
    expect(colsByName.created_at?.type).toBe('timestamp with time zone');
    expect(colsByName.created_at?.default).toContain('now()');
  });

  it('returns simple primary key', async () => {
    const result = (await describeTable.handler({ table: 'parents' })) as DescribeOutput;
    expect(result.primaryKey).toEqual(['id']);
  });

  it('returns composite primary key in declared order', async () => {
    const result = (await describeTable.handler({ table: 'composite_pk' })) as DescribeOutput;
    expect(result.primaryKey).toEqual(['a', 'b']);
  });

  it('returns FK with onDelete=CASCADE', async () => {
    const result = (await describeTable.handler({ table: 'children' })) as DescribeOutput;
    expect(result.foreignKeys.length).toBe(1);
    const fk = result.foreignKeys[0]!;
    expect(fk.columns).toEqual(['parent_id']);
    expect(fk.references.table).toBe('parents');
    expect(fk.references.columns).toEqual(['id']);
    expect(fk.onDelete).toBe('CASCADE');
    expect(fk.onUpdate).toBe('NO ACTION');
  });

  it('returns composite FK with SET NULL and column order preserved', async () => {
    const result = (await describeTable.handler({ table: 'composite_fk' })) as DescribeOutput;
    expect(result.foreignKeys.length).toBe(1);
    const fk = result.foreignKeys[0]!;
    expect(fk.columns).toEqual(['x', 'y']);
    expect(fk.references.table).toBe('composite_pk');
    expect(fk.references.columns).toEqual(['a', 'b']);
    expect(fk.onDelete).toBe('SET NULL');
    expect(fk.onUpdate).toBe('NO ACTION');
  });

  it('returns UNIQUE and CHECK constraints', async () => {
    const parentsResult = (await describeTable.handler({ table: 'parents' })) as DescribeOutput;
    const childrenResult = (await describeTable.handler({ table: 'children' })) as DescribeOutput;
    const uniq = parentsResult.constraints.find((c) => c.type === 'UNIQUE');
    expect(uniq).toBeDefined();
    expect(uniq?.definition).toContain('UNIQUE');
    expect(uniq?.definition).toContain('code');
    const check = childrenResult.constraints.find((c) => c.type === 'CHECK');
    expect(check).toBeDefined();
    expect(check?.definition).toContain('CHECK');
    expect(check?.definition).toContain('age');
  });

  it('returns multiple indexes in alphabetical order', async () => {
    const result = (await describeTable.handler({ table: 'children' })) as DescribeOutput;
    const idxNames = result.indexes.map((i) => i.name);
    expect(idxNames.length).toBeGreaterThanOrEqual(2);
    expect(idxNames).toEqual([...idxNames].sort());
    const named = result.indexes.find((i) => i.name === 'idx_children_parent');
    expect(named?.columns).toEqual(['parent_id']);
    expect(named?.unique).toBe(false);
    expect(named?.method).toBe('btree');
  });

  it('throws TABLE_NOT_FOUND for missing table', async () => {
    let caught: unknown;
    try {
      await describeTable.handler({ table: 'no_such_table_xyz' });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(McpError);
    expect((caught as McpError).data).toMatchObject({ code: 'TABLE_NOT_FOUND' });
  });
});
