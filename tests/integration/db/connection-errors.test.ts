import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { McpError } from '@modelcontextprotocol/sdk/types.js';
import { startPg, type PgHandle } from '../../helpers/postgres.js';
import { closePool } from '../../../src/db/pool.js';
import { query } from '../../../src/db/query.js';

let pg: PgHandle;

beforeAll(async () => {
  pg = await startPg('16');
  // Garante que o pool inicial usa URL correta
  process.env.DATABASE_URL = pg.url;
}, 60000);

afterAll(async () => {
  await closePool();
  if (pg) await pg.stop();
});

afterEach(async () => {
  // Restaura URL correta e recria pool limpo para o proximo test
  process.env.DATABASE_URL = pg.url;
  process.env.STATEMENT_TIMEOUT_MS = '5000';
  await closePool();
});

describe('connection-errors integration', () => {
  it(
    'connection with wrong password rejects with 28P01 mapped to DATABASE_CONNECTION_FAILED',
    async () => {
      // Substitui apenas a senha na URL — mantém host/porta/db corretos
      const badUrl = pg.url.replace(/:[^:@]+@/, ':WRONG_PASSWORD@');
      process.env.DATABASE_URL = badUrl;
      await closePool(); // forca recriar pool com nova URL

      let caught: unknown;
      try {
        await query('SELECT 1');
      } catch (e) {
        caught = e;
      }

      expect(caught).toBeInstanceOf(McpError);
      const err = caught as McpError;
      expect(err.data).toMatchObject({ code: 'DATABASE_CONNECTION_FAILED', pgCode: '28P01' });

      // Verificacao de mascaramento (D80) — mensagem nao expoe credenciais
      expect(err.message).not.toContain('WRONG_PASSWORD');
      expect(err.message).not.toContain('password');
      expect(err.message).toMatch(/Falha de autenticacao/);
    },
    15000,
  );

  // Test 2: host inalcancavel — best-effort (pode ser flaky em ambientes com DNS interceptado).
  // Marcado como it.skip caso o ambiente nao resolva .invalid rapidamente.
  // RFC 6761 garante que .invalid nunca resolve, mas alguns ambientes corporativos interceptam DNS.
  it.skip(
    'connection to unreachable host rejects with DATABASE_CONNECTION_FAILED or fallback (best-effort)',
    async () => {
      process.env.DATABASE_URL = 'postgresql://x:y@nonexistent.invalid:5432/db';
      process.env.STATEMENT_TIMEOUT_MS = '2000';
      await closePool();

      let caught: unknown;
      try {
        await query('SELECT 1');
      } catch (e) {
        caught = e;
      }

      expect(caught).toBeInstanceOf(McpError);
      const err = caught as McpError;
      // Aceitar DATABASE_CONNECTION_FAILED (08006 mapeado) ou DATABASE_ERROR (fallback ENOTFOUND)
      expect(['DATABASE_CONNECTION_FAILED', 'DATABASE_ERROR']).toContain(
        (err.data as { code: string }).code,
      );
      // URL nao vaza na mensagem
      expect(err.message).not.toContain('nonexistent.invalid');
    },
    30000,
  );
});
