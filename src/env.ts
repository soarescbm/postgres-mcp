export type LogLevel = 'info' | 'warn' | 'error';

export type EnvConfig = {
  databaseUrl: string;
  poolMax: number;
  statementTimeoutMs: number;
  logLevel: LogLevel;
};

function parsePositiveInt(name: string, raw: string | undefined, defaultValue: number): number {
  if (raw === undefined || raw === '') return defaultValue;
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0 || n > Number.MAX_SAFE_INTEGER) {
    throw new Error(`${name} must be a positive safe integer, got: ${raw}`);
  }
  return n;
}

function parseLogLevel(raw: string | undefined): LogLevel {
  if (raw === undefined || raw === '') return 'info';
  if (raw === 'info' || raw === 'warn' || raw === 'error') return raw;
  throw new Error(`LOG_LEVEL must be info|warn|error, got: ${raw}`);
}

export function loadEnv(env: NodeJS.ProcessEnv = process.env): EnvConfig {
  const databaseUrl = env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required');
  }
  return {
    databaseUrl,
    poolMax: parsePositiveInt('POOL_MAX', env.POOL_MAX, 5),
    statementTimeoutMs: parsePositiveInt('STATEMENT_TIMEOUT_MS', env.STATEMENT_TIMEOUT_MS, 10000),
    logLevel: parseLogLevel(env.LOG_LEVEL),
  };
}
