import { McpError, ErrorCode } from '@modelcontextprotocol/sdk/types.js';

export type SemanticDbCode =
  | 'TABLE_NOT_FOUND'
  | 'COLUMN_NOT_FOUND'
  | 'INVALID_QUERY'
  | 'CONSTRAINT_VIOLATION'
  | 'QUERY_TIMEOUT'
  | 'POOL_EXHAUSTED'
  | 'CONCURRENCY_ERROR'
  | 'DATABASE_CONNECTION_FAILED'
  | 'DATABASE_ERROR';

type Mapping = { code: SemanticDbCode; message: (orig: string) => string };

const PG_CODE_MAP: Record<string, Mapping> = {
  '42P01': { code: 'TABLE_NOT_FOUND', message: (orig) => `Tabela nao encontrada: ${orig}` },
  '42703': { code: 'COLUMN_NOT_FOUND', message: (orig) => `Coluna nao encontrada: ${orig}` },
  '42601': { code: 'INVALID_QUERY', message: (orig) => `Erro de sintaxe SQL: ${orig}` },
  '23505': { code: 'CONSTRAINT_VIOLATION', message: (orig) => `Violacao de unique: ${orig}` },
  '23503': { code: 'CONSTRAINT_VIOLATION', message: (orig) => `Violacao de FK: ${orig}` },
  '23502': { code: 'CONSTRAINT_VIOLATION', message: (orig) => `Violacao de NOT NULL: ${orig}` },
  '23514': { code: 'CONSTRAINT_VIOLATION', message: (orig) => `Violacao de CHECK: ${orig}` },
  '57014': { code: 'QUERY_TIMEOUT', message: () => 'Query excedeu statement_timeout' },
  '53300': { code: 'POOL_EXHAUSTED', message: () => 'Pool de conexoes Postgres saturado' },
  '2BP01': { code: 'CONSTRAINT_VIOLATION', message: (orig) => `Violacao de dependencia: ${orig}` },

  // Concorrencia (Classe 40)
  '40001': { code: 'CONCURRENCY_ERROR', message: () => 'Conflito de serializacao (retry recomendado)' },
  '40P01': { code: 'CONCURRENCY_ERROR', message: () => 'Deadlock detectado' },

  // Conexao / autenticacao (Classes 08 e 28) — mensagens mascaradas (D80)
  '28P01': { code: 'DATABASE_CONNECTION_FAILED', message: () => 'Falha de autenticacao com o banco de dados' },
  '28000': { code: 'DATABASE_CONNECTION_FAILED', message: () => 'Falha de autorizacao com o banco de dados' },
  '08006': { code: 'DATABASE_CONNECTION_FAILED', message: () => 'Falha de conexao com o banco de dados' },
};

function isPgLikeError(err: unknown): err is { code?: string; message: string } {
  return (
    typeof err === 'object' &&
    err !== null &&
    'message' in err &&
    typeof (err as { message: unknown }).message === 'string'
  );
}

export function wrapDbError(err: unknown): McpError {
  if (err instanceof McpError) return err;

  if (!isPgLikeError(err)) {
    return new McpError(ErrorCode.InternalError, 'Erro desconhecido no banco de dados', {
      code: 'DATABASE_ERROR',
    });
  }

  const pgCode = err.code;
  const mapping = pgCode ? PG_CODE_MAP[pgCode] : undefined;

  if (mapping) {
    return new McpError(ErrorCode.InternalError, mapping.message(err.message), {
      code: mapping.code,
      pgCode,
    });
  }

  return new McpError(ErrorCode.InternalError, err.message, {
    code: 'DATABASE_ERROR',
    ...(pgCode ? { pgCode } : {}),
  });
}
