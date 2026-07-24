import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import { startPg, type PgHandle } from '../../helpers/postgres.js';
import { closePool } from '../../../src/db/pool.js';
import { query } from '../../../src/db/query.js';

let handle: PgHandle;

beforeAll(async () => {
  handle = await startPg('16');
  process.env.DATABASE_URL = handle.url;
  process.env.STATEMENT_TIMEOUT_MS = '2000';
  process.env.POOL_MAX = '5';
});

afterAll(async () => {
  await closePool();
  if (handle) await handle.stop();
});

describe('Pool integration', () => {
  it('connects and runs SELECT 1', async () => {
    const r = await query<{ x: number }>('SELECT 1::int AS x');
    expect(r.rowCount).toBe(1);
    expect(r.rows[0]?.x).toBe(1);
  });

  it('applies statement_timeout (rejects with pgCode 57014)', async () => {
    const start = Date.now();
    await expect(query('SELECT pg_sleep(5)')).rejects.toMatchObject({
      data: { code: 'QUERY_TIMEOUT', pgCode: '57014' },
    });
    const elapsed = Date.now() - start;
    expect(elapsed).toBeLessThan(3500);
  });

  it('closePool releases connections', async () => {
    // Ensure pool has at least one connection
    await query('SELECT 1');

    // Inspect via a separate raw Client (not the singleton pool)
    const inspector = new pg.Client({ connectionString: handle.url });
    await inspector.connect();
    const beforeRow = await inspector.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM pg_stat_activity WHERE application_name = 'postgres-mcp'",
    );

    await closePool();
    // Allow Postgres to process the disconnects
    await new Promise<void>((resolve) => setTimeout(resolve, 300));

    const afterRow = await inspector.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM pg_stat_activity WHERE application_name = 'postgres-mcp'",
    );
    await inspector.end();

    const before = Number(beforeRow.rows[0]!.count);
    const after = Number(afterRow.rows[0]!.count);
    expect(before).toBeGreaterThan(0);
    expect(after).toBe(0);
  });
});
