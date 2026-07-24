import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { McpError } from '@modelcontextprotocol/sdk/types.js';
import { startPg, type PgHandle } from '../../helpers/postgres.js';
import { closePool } from '../../../src/db/pool.js';
import { assertTableExists } from '../../../src/db/catalog.js';
import { query } from '../../../src/db/query.js';

let handle: PgHandle;

beforeAll(async () => {
  handle = await startPg('16');
  process.env.DATABASE_URL = handle.url;
  process.env.STATEMENT_TIMEOUT_MS = '5000';
  process.env.POOL_MAX = '5';
  await query('CREATE TABLE public.foo (id int)');
});

afterAll(async () => {
  await closePool();
  if (handle) await handle.stop();
});

describe('assertTableExists', () => {
  it('returns oid for existing table', async () => {
    const { oid } = await assertTableExists('public', 'foo');
    expect(oid).toBeGreaterThan(0);
  });

  it('throws TABLE_NOT_FOUND for missing table', async () => {
    let caught: unknown;
    try {
      await assertTableExists('public', 'no_such_table_xyz');
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(McpError);
    expect((caught as McpError).data).toMatchObject({ code: 'TABLE_NOT_FOUND' });
  });

  it('throws TABLE_NOT_FOUND for missing schema (treated the same)', async () => {
    let caught: unknown;
    try {
      await assertTableExists('no_such_schema_xyz', 'foo');
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(McpError);
    expect((caught as McpError).data).toMatchObject({ code: 'TABLE_NOT_FOUND' });
  });
});
