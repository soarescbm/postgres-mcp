import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, type PgHandle } from '../../helpers/postgres.js';
import { closePool } from '../../../src/db/pool.js';
import { tool as listSchemas } from '../../../src/tools/list-schemas.js';

let handle: PgHandle;

beforeAll(async () => {
  handle = await startPg('16');
  process.env.DATABASE_URL = handle.url;
  process.env.STATEMENT_TIMEOUT_MS = '5000';
  process.env.POOL_MAX = '5';
});

afterAll(async () => {
  await closePool();
  if (handle) await handle.stop();
});

describe('list_schemas tool', () => {
  it('returns user schemas by default, excluding system schemas', async () => {
    const result = (await listSchemas.handler({})) as Array<{ name: string; owner: string }>;
    const names = result.map((s) => s.name);
    expect(names).toContain('public');
    expect(names).not.toContain('pg_catalog');
    expect(names).not.toContain('information_schema');
  });

  it('includes system schemas when include_system=true', async () => {
    const result = (await listSchemas.handler({ include_system: true })) as Array<{
      name: string;
    }>;
    const names = result.map((s) => s.name);
    expect(names).toContain('pg_catalog');
    expect(names).toContain('information_schema');
  });

  it('returns schemas in alphabetical order', async () => {
    const result = (await listSchemas.handler({})) as Array<{ name: string }>;
    const names = result.map((s) => s.name);
    expect(names).toEqual([...names].sort());
  });
});
