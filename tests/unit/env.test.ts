import { describe, it, expect } from 'vitest';
import { loadEnv } from '../../src/env.js';

describe('loadEnv', () => {
  it('throws when DATABASE_URL is missing', () => {
    expect(() => loadEnv({})).toThrow('DATABASE_URL is required');
  });

  it('throws when DATABASE_URL is empty string', () => {
    expect(() => loadEnv({ DATABASE_URL: '' })).toThrow('DATABASE_URL is required');
  });

  it('throws when DATABASE_URL is whitespace only', () => {
    expect(() => loadEnv({ DATABASE_URL: '   ' })).toThrow('DATABASE_URL is required');
  });

  it('applies defaults when optional vars are missing', () => {
    const cfg = loadEnv({ DATABASE_URL: 'postgres://x' });
    expect(cfg.databaseUrl).toBe('postgres://x');
    expect(cfg.poolMax).toBe(5);
    expect(cfg.statementTimeoutMs).toBe(10000);
    expect(cfg.logLevel).toBe('info');
  });

  it('rejects non-numeric POOL_MAX', () => {
    expect(() => loadEnv({ DATABASE_URL: 'postgres://x', POOL_MAX: 'abc' })).toThrow(/POOL_MAX/);
  });

  it('rejects POOL_MAX=0', () => {
    expect(() => loadEnv({ DATABASE_URL: 'postgres://x', POOL_MAX: '0' })).toThrow(/POOL_MAX/);
  });

  it('rejects STATEMENT_TIMEOUT_MS=0', () => {
    expect(() =>
      loadEnv({ DATABASE_URL: 'postgres://x', STATEMENT_TIMEOUT_MS: '0' }),
    ).toThrow(/STATEMENT_TIMEOUT_MS/);
  });

  it('rejects negative STATEMENT_TIMEOUT_MS', () => {
    expect(() =>
      loadEnv({ DATABASE_URL: 'postgres://x', STATEMENT_TIMEOUT_MS: '-100' }),
    ).toThrow(/STATEMENT_TIMEOUT_MS/);
  });

  it('rejects POOL_MAX in scientific notation beyond MAX_SAFE_INTEGER', () => {
    expect(() => loadEnv({ DATABASE_URL: 'postgres://x', POOL_MAX: '1e21' })).toThrow(
      /POOL_MAX must be a positive safe integer/,
    );
  });

  it('rejects STATEMENT_TIMEOUT_MS in scientific notation beyond MAX_SAFE_INTEGER', () => {
    expect(() =>
      loadEnv({ DATABASE_URL: 'postgres://x', STATEMENT_TIMEOUT_MS: '1e21' }),
    ).toThrow(/STATEMENT_TIMEOUT_MS must be a positive safe integer/);
  });

  it('rejects invalid LOG_LEVEL', () => {
    expect(() => loadEnv({ DATABASE_URL: 'postgres://x', LOG_LEVEL: 'debug' })).toThrow(
      /LOG_LEVEL/,
    );
  });

  it('accepts custom values', () => {
    const cfg = loadEnv({
      DATABASE_URL: 'postgres://x',
      POOL_MAX: '10',
      STATEMENT_TIMEOUT_MS: '5000',
      LOG_LEVEL: 'warn',
    });
    expect(cfg.poolMax).toBe(10);
    expect(cfg.statementTimeoutMs).toBe(5000);
    expect(cfg.logLevel).toBe('warn');
  });

  it('trims DATABASE_URL', () => {
    const cfg = loadEnv({ DATABASE_URL: '  postgres://x  ' });
    expect(cfg.databaseUrl).toBe('postgres://x');
  });
});
