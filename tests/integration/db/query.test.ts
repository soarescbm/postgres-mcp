import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { McpError } from '@modelcontextprotocol/sdk/types.js';
import { startPg, type PgHandle } from '../../helpers/postgres.js';
import { closePool } from '../../../src/db/pool.js';
import { query } from '../../../src/db/query.js';
import { log } from '../../../src/log.js';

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

describe('query integration', () => {
  it('runs parametrized query', async () => {
    const r = await query<{ n: number }>('SELECT $1::int AS n', [42]);
    expect(r.rowCount).toBe(1);
    expect(r.rows[0]?.n).toBe(42);
  });

  it('wraps undefined_table as McpError TABLE_NOT_FOUND', async () => {
    let err: unknown;
    try {
      await query('SELECT * FROM no_such_table_xyz');
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(McpError);
    const data = (err as McpError).data as { code: string; pgCode?: string };
    expect(data.code).toBe('TABLE_NOT_FOUND');
    expect(data.pgCode).toBe('42P01');
    // Mensagem nao expoe stack interno
    expect((err as Error).message).not.toMatch(/\n\s+at\s/);
  });

  it('int8 round-trip beyond MAX_SAFE_INTEGER emits warning', async () => {
    const warnSpy = vi.spyOn(log, 'warn');
    try {
      await query('CREATE TEMP TABLE big_int_test (n BIGINT)');
      await query('INSERT INTO big_int_test VALUES ($1::bigint)', ['9007199254740993']);
      const r = await query<{ n: number }>('SELECT n FROM big_int_test');
      expect(r.rows[0]?.n).toBeTypeOf('number');
      // Verificou-se que precisao foi perdida (esperado — documenta limite)
      expect(Number.isSafeInteger(r.rows[0]!.n)).toBe(false);
      expect(warnSpy).toHaveBeenCalledWith(
        'int8 value exceeds Number.MAX_SAFE_INTEGER',
        expect.objectContaining({ raw: '9007199254740993' }),
      );
    } finally {
      warnSpy.mockRestore();
    }
  });
});
