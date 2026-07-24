import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { McpError } from '@modelcontextprotocol/sdk/types.js';
import { startPg, type PgHandle } from '../../helpers/postgres.js';
import { closePool } from '../../../src/db/pool.js';
import { tool as runSelect } from '../../../src/tools/run-select.js';
import { query } from '../../../src/db/query.js';

type RunSelectOutput = {
  columns: Array<{ name: string; type: string }>;
  rows: Array<Record<string, unknown>>;
  rowCount: number;
  durationMs: number;
};

let handle: PgHandle;

beforeAll(async () => {
  handle = await startPg('16');
  process.env.DATABASE_URL = handle.url;
  process.env.STATEMENT_TIMEOUT_MS = '5000';
  process.env.POOL_MAX = '5';
  await query(
    `CREATE TABLE public.items (id serial PRIMARY KEY, name text, data jsonb, ts timestamptz DEFAULT now())`,
  );
  await query(
    `INSERT INTO public.items (name, data) VALUES ('a', '{"x":1}'::jsonb), ('b', '{"x":2}'::jsonb)`,
  );
});

afterAll(async () => {
  await closePool();
  if (handle) await handle.stop();
});

describe('run_select tool', () => {
  it('runs a basic SELECT and returns typed columns', async () => {
    const result = (await runSelect.handler({ sql: 'SELECT 1::int AS x' })) as RunSelectOutput;
    expect(result.rowCount).toBe(1);
    expect(result.rows).toEqual([{ x: 1 }]);
    expect(result.columns).toEqual([{ name: 'x', type: 'integer' }]);
    expect(typeof result.durationMs).toBe('number');
    expect(Number.isFinite(result.durationMs)).toBe(true);
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('runs parametrized query', async () => {
    const result = (await runSelect.handler({
      sql: 'SELECT $1::int + $2::int AS sum',
      params: [2, 3],
    })) as RunSelectOutput;
    expect(result.rows[0]?.sum).toBe(5);
    expect(result.columns[0]?.name).toBe('sum');
    expect(result.columns[0]?.type).toBe('integer');
  });

  it('resolves common types for SELECT against real table', async () => {
    const result = (await runSelect.handler({
      sql: 'SELECT id, name, data, ts FROM items ORDER BY id LIMIT 1',
    })) as RunSelectOutput;
    const byName = Object.fromEntries(result.columns.map((c) => [c.name, c.type]));
    expect(byName.id).toBe('integer');
    expect(byName.name).toBe('text');
    expect(byName.data).toBe('jsonb');
    expect(byName.ts).toBe('timestamptz');
  });

  it('wraps EXPLAIN when explain=true', async () => {
    const result = (await runSelect.handler({
      sql: 'SELECT * FROM items',
      explain: true,
    })) as RunSelectOutput;
    // EXPLAIN (FORMAT JSON) returns a single row with the plan in a JSON column.
    // Note: pg's rowCount reflects command tag (0 for EXPLAIN), not response rows.
    expect(result.rows.length).toBe(1);
    const firstRow = result.rows[0]!;
    const planValue = Object.values(firstRow)[0];
    expect(planValue).toBeDefined();
  });

  it('rejects non-SELECT with INVALID_QUERY error', async () => {
    let caught: unknown;
    try {
      await runSelect.handler({ sql: 'DELETE FROM items' });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(McpError);
    expect((caught as McpError).data).toMatchObject({ code: 'INVALID_QUERY' });
  });

  it('rejects multi-statement', async () => {
    let caught: unknown;
    try {
      await runSelect.handler({ sql: 'SELECT 1; DELETE FROM items' });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(McpError);
    expect((caught as McpError).data).toMatchObject({ code: 'INVALID_QUERY' });
  });

  it('rejects CTE with embedded DELETE (AST detects)', async () => {
    let caught: unknown;
    try {
      await runSelect.handler({
        sql: 'WITH x AS (DELETE FROM items RETURNING *) SELECT * FROM x',
      });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(McpError);
    expect((caught as McpError).data).toMatchObject({ code: 'INVALID_QUERY' });
  });

  it('returns empty rows but populated columns for an empty table', async () => {
    await query('CREATE TABLE public.empty_t (id int, label text)');
    const result = (await runSelect.handler({
      sql: 'SELECT id, label FROM empty_t',
    })) as RunSelectOutput;
    expect(result.rowCount).toBe(0);
    expect(result.rows).toEqual([]);
    expect(result.columns.map((c) => c.name)).toEqual(['id', 'label']);
    expect(result.columns.map((c) => c.type)).toEqual(['integer', 'text']);
  });

  it('returns oid:N fallback for OIDs missing from types-map', async () => {
    // `inet` is OID 869, intentionally absent from TYPE_OID_MAP.
    const result = (await runSelect.handler({
      sql: "SELECT '192.168.0.1'::inet AS ip",
    })) as RunSelectOutput;
    expect(result.columns).toEqual([{ name: 'ip', type: 'oid:869' }]);
  });

  it('reports parse errors as INVALID_QUERY', async () => {
    let caught: unknown;
    try {
      await runSelect.handler({ sql: 'SELE 1' });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(McpError);
    expect((caught as McpError).data).toMatchObject({ code: 'INVALID_QUERY' });
  });
});
