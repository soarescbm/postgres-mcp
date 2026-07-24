import pg from 'pg';
import type { Pool, PoolConfig } from 'pg';
import { loadEnv } from '../env.js';
import { log } from '../log.js';

// int8 (BIGINT, OID 20) returns string by default in node-postgres to avoid precision loss.
// We convert to number with a warning when exceeding safe integer range. This is intentional
// for ergonomics; tools that need full bigint precision should opt-in via a separate path.
pg.types.setTypeParser(20, (raw: string) => {
  const n = Number(raw);
  if (!Number.isSafeInteger(n)) {
    log.warn('int8 value exceeds Number.MAX_SAFE_INTEGER', { raw, parsed: n });
  }
  return n;
});

let pool: Pool | undefined;

export function getPool(): Pool {
  if (pool !== undefined) return pool;
  const env = loadEnv();
  // statement_timeout is applied via Postgres startup options (server-side, per-connection).
  // Reasons: (1) SET command does not support $1 parameter binding -> 42601 syntax error;
  // (2) Setting it in pool.on('connect') queues a second query on a still-busy client, which
  // triggers a pg@8 deprecation warning. The options string takes a validated integer from env.ts
  // so there is no injection risk.
  const config: PoolConfig = {
    connectionString: env.databaseUrl,
    max: env.poolMax,
    application_name: 'postgres-mcp',
    options: `-c statement_timeout=${env.statementTimeoutMs}`,
  };
  const p = new pg.Pool(config);
  p.on('error', (err) => {
    log.error('pool error', { err });
  });
  pool = p;
  return pool;
}

export async function closePool(): Promise<void> {
  if (pool === undefined) return;
  const p = pool;
  pool = undefined;
  await p.end();
}
