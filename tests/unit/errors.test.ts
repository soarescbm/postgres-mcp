import { describe, it, expect } from 'vitest';
import { McpError, ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { wrapDbError } from '../../src/db/errors.js';

function dataOf(err: McpError): { code: string; pgCode?: string } {
  return err.data as { code: string; pgCode?: string };
}

describe('wrapDbError', () => {
  it('passes through McpError instances unchanged', () => {
    const orig = new McpError(ErrorCode.MethodNotFound, 'x');
    expect(wrapDbError(orig)).toBe(orig);
  });

  it('returns DATABASE_ERROR for null/undefined', () => {
    const wrapped = wrapDbError(null);
    expect(wrapped).toBeInstanceOf(McpError);
    expect(dataOf(wrapped).code).toBe('DATABASE_ERROR');
  });

  it('returns DATABASE_ERROR for primitives', () => {
    const wrapped = wrapDbError('string error');
    expect(dataOf(wrapped).code).toBe('DATABASE_ERROR');
  });

  it('maps 42P01 to TABLE_NOT_FOUND', () => {
    const wrapped = wrapDbError({ code: '42P01', message: 'relation "users" does not exist' });
    expect(wrapped).toBeInstanceOf(McpError);
    expect(dataOf(wrapped).code).toBe('TABLE_NOT_FOUND');
    expect(dataOf(wrapped).pgCode).toBe('42P01');
    expect(wrapped.message).toContain('Tabela nao encontrada');
  });

  it('maps 42703 to COLUMN_NOT_FOUND', () => {
    const wrapped = wrapDbError({ code: '42703', message: 'column "x" does not exist' });
    expect(dataOf(wrapped).code).toBe('COLUMN_NOT_FOUND');
  });

  it('maps 42601 to INVALID_QUERY', () => {
    const wrapped = wrapDbError({ code: '42601', message: 'syntax error at end of input' });
    expect(dataOf(wrapped).code).toBe('INVALID_QUERY');
  });

  it('maps 23505 (unique_violation) to CONSTRAINT_VIOLATION', () => {
    const wrapped = wrapDbError({ code: '23505', message: 'duplicate key value' });
    expect(dataOf(wrapped).code).toBe('CONSTRAINT_VIOLATION');
  });

  it('maps 23503 (fk_violation) to CONSTRAINT_VIOLATION', () => {
    const wrapped = wrapDbError({ code: '23503', message: 'fk violation' });
    expect(dataOf(wrapped).code).toBe('CONSTRAINT_VIOLATION');
  });

  it('maps 23502 (not_null_violation) to CONSTRAINT_VIOLATION', () => {
    const wrapped = wrapDbError({ code: '23502', message: 'null in NOT NULL column' });
    expect(dataOf(wrapped).code).toBe('CONSTRAINT_VIOLATION');
  });

  it('maps 23514 (check_violation) to CONSTRAINT_VIOLATION', () => {
    const wrapped = wrapDbError({ code: '23514', message: 'check failed' });
    expect(dataOf(wrapped).code).toBe('CONSTRAINT_VIOLATION');
  });

  it('maps 57014 to QUERY_TIMEOUT', () => {
    const wrapped = wrapDbError({ code: '57014', message: 'canceling statement due to user request' });
    expect(dataOf(wrapped).code).toBe('QUERY_TIMEOUT');
    expect(wrapped.message).toContain('statement_timeout');
  });

  it('maps 53300 to POOL_EXHAUSTED', () => {
    const wrapped = wrapDbError({ code: '53300', message: 'too many connections' });
    expect(dataOf(wrapped).code).toBe('POOL_EXHAUSTED');
  });

  it('returns DATABASE_ERROR with pgCode for unknown pg code', () => {
    const wrapped = wrapDbError({ code: 'XX000', message: 'internal error' });
    expect(dataOf(wrapped).code).toBe('DATABASE_ERROR');
    expect(dataOf(wrapped).pgCode).toBe('XX000');
  });

  it('returns DATABASE_ERROR without pgCode when no code provided', () => {
    const wrapped = wrapDbError({ message: 'something went wrong' });
    expect(dataOf(wrapped).code).toBe('DATABASE_ERROR');
    expect(dataOf(wrapped).pgCode).toBeUndefined();
  });

  it('never includes stack trace in message', () => {
    const e = new Error('boom');
    const wrapped = wrapDbError(e);
    // McpError prefixes message with "MCP error -32603: " — accept it but ensure no stack
    expect(wrapped.message).toContain('boom');
    expect(wrapped.message).not.toMatch(/\n\s+at\s/);
  });

  it('maps 40001 (serialization_failure) to CONCURRENCY_ERROR', () => {
    const wrapped = wrapDbError({ code: '40001', message: 'could not serialize access due to concurrent update' });
    expect(wrapped).toBeInstanceOf(McpError);
    expect(dataOf(wrapped).code).toBe('CONCURRENCY_ERROR');
    expect(dataOf(wrapped).pgCode).toBe('40001');
    expect(wrapped.message).toMatch(/Conflito de serializacao/);
  });

  it('maps 40P01 (deadlock_detected) to CONCURRENCY_ERROR', () => {
    const wrapped = wrapDbError({ code: '40P01', message: 'deadlock detected' });
    expect(wrapped).toBeInstanceOf(McpError);
    expect(dataOf(wrapped).code).toBe('CONCURRENCY_ERROR');
    expect(dataOf(wrapped).pgCode).toBe('40P01');
    expect(wrapped.message).toMatch(/Deadlock detectado/);
  });

  it('maps 28P01 (invalid_password) to DATABASE_CONNECTION_FAILED with masked message', () => {
    const wrapped = wrapDbError({ code: '28P01', message: 'password authentication failed for user "postgres_mcp"' });
    expect(wrapped).toBeInstanceOf(McpError);
    expect(dataOf(wrapped).code).toBe('DATABASE_CONNECTION_FAILED');
    expect(dataOf(wrapped).pgCode).toBe('28P01');
    expect(wrapped.message).toMatch(/Falha de autenticacao/);
  });

  it('maps 28000 (invalid_authorization) to DATABASE_CONNECTION_FAILED with masked message', () => {
    const wrapped = wrapDbError({ code: '28000', message: 'role "admin" is not permitted to log in' });
    expect(wrapped).toBeInstanceOf(McpError);
    expect(dataOf(wrapped).code).toBe('DATABASE_CONNECTION_FAILED');
    expect(dataOf(wrapped).pgCode).toBe('28000');
    expect(wrapped.message).toMatch(/Falha de autorizacao/);
  });

  it('maps 08006 (connection_failure) to DATABASE_CONNECTION_FAILED with masked message', () => {
    const wrapped = wrapDbError({ code: '08006', message: 'connection failure: could not connect to server' });
    expect(wrapped).toBeInstanceOf(McpError);
    expect(dataOf(wrapped).code).toBe('DATABASE_CONNECTION_FAILED');
    expect(dataOf(wrapped).pgCode).toBe('08006');
    expect(wrapped.message).toMatch(/Falha de conexao/);
  });

  it('connection errors mask credentials in message (D80)', () => {
    // Simula erro real do pg com username exposto — mensagem deve ser mascarada
    const wrapped = wrapDbError({
      code: '28P01',
      message: 'password authentication failed for user "secret_user"',
    });
    expect(wrapped.message).not.toContain('secret_user');
    expect(wrapped.message).not.toContain('password');
    expect(wrapped.message).toMatch(/Falha de autenticacao/);
    expect(dataOf(wrapped).code).toBe('DATABASE_CONNECTION_FAILED');
    expect(dataOf(wrapped).pgCode).toBe('28P01');
  });
});
