import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { McpError } from '@modelcontextprotocol/sdk/types.js';
import { startPg, type PgHandle } from '../../helpers/postgres.js';
import { closePool } from '../../../src/db/pool.js';
import { tool as updateRows } from '../../../src/tools/update-rows.js';
import { query } from '../../../src/db/query.js';

let handle: PgHandle;

beforeAll(async () => {
  handle = await startPg('16');
  process.env.DATABASE_URL = handle.url;
  process.env.STATEMENT_TIMEOUT_MS = '15000';
  process.env.POOL_MAX = '5';

  await query(`
    CREATE TABLE public.users (
      id serial PRIMARY KEY,
      name text,
      status text DEFAULT 'active'
    )
  `);

  await query(`
    CREATE TABLE public.orders (
      id serial PRIMARY KEY,
      user_id int NOT NULL REFERENCES public.users(id)
    )
  `);
});

afterAll(async () => {
  await closePool();
  if (handle) await handle.stop();
});

// Re-seed antes de cada test para garantir isolamento
beforeEach(async () => {
  await query('TRUNCATE public.orders, public.users RESTART IDENTITY CASCADE');
  await query(`
    INSERT INTO public.users (name, status) VALUES
      ('Alice', 'active'),
      ('Bob', 'active'),
      ('Carol', 'inactive'),
      ('Dave', 'inactive'),
      ('Eve', 'inactive')
  `);
});

// Helper: conta users por status
async function countByStatus(status: string): Promise<number> {
  const r = await query<{ count: string }>(
    'SELECT count(*)::text AS count FROM public.users WHERE status = $1',
    [status],
  );
  return Number(r.rows[0]!.count);
}

// Helper: busca nome pelo id
async function getNameById(id: number): Promise<string | null> {
  const r = await query<{ name: string | null }>(
    'SELECT name FROM public.users WHERE id = $1',
    [id],
  );
  return r.rows[0]?.name ?? null;
}

describe('update_rows tool', () => {
  it('happy path — UPDATE 1 row e verifica alteracao persistida', async () => {
    const result = (await updateRows.handler({
      table: 'users',
      set: { name: 'NewName' },
      where: { id: 1 },
      confirm: true,
    })) as { mode: string; affectedRows: number };

    expect(result.mode).toBe('executed');
    expect(result.affectedRows).toBe(1);

    const name = await getNameById(1);
    expect(name).toBe('NewName');
  });

  it('UPDATE N rows — atualiza todos os inactive e verifica contagem', async () => {
    const result = (await updateRows.handler({
      table: 'users',
      set: { status: 'archived' },
      where: { status: 'inactive' },
      confirm: true,
    })) as { mode: string; affectedRows: number };

    expect(result.mode).toBe('executed');
    expect(result.affectedRows).toBe(3);

    const archivedCount = await countByStatus('archived');
    expect(archivedCount).toBe(3);
  });

  it('preview NAO altera — count idempotente apos confirm:false', async () => {
    const nameBefore = await getNameById(1);

    const result = (await updateRows.handler({
      table: 'users',
      set: { name: 'should_not_change' },
      where: { id: 1 },
      confirm: false,
    })) as { mode: string; estimatedRows: number; warnings: string[] };

    expect(result.mode).toBe('preview');
    expect(result.estimatedRows).toBe(1);
    expect(result.warnings).toEqual([]);

    // Valor deve permanecer inalterado — stop condition #1
    const nameAfter = await getNameById(1);
    expect(nameAfter).toBe(nameBefore);
    expect(nameAfter).toBe('Alice');
  });

  it('where vazio rejeitado com mensagem MISSING_WHERE via Zod', async () => {
    let caughtError: unknown;
    try {
      await updateRows.handler({
        table: 'users',
        set: { name: 'x' },
        where: {},
        confirm: true,
      });
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeDefined();
    // ZodError e lancado pelo refine — catch global em server.ts converte para McpError(INVALID_INPUT)
    // No contexto de testes diretos do handler, o ZodError sobe diretamente
    const err = caughtError as Error;
    expect(err.message).toContain('where must not be empty');
  });

  it('set vazio rejeitado com mensagem MISSING_SET via Zod', async () => {
    let caughtError: unknown;
    try {
      await updateRows.handler({
        table: 'users',
        set: {},
        where: { id: 1 },
        confirm: true,
      });
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeDefined();
    const err = caughtError as Error;
    expect(err.message).toContain('set must not be empty');
  });

  it('FK violation — update de PK referenciada por orders lanca CONSTRAINT_VIOLATION', async () => {
    // Pre-inserir order referenciando user id=1
    await query('INSERT INTO public.orders (user_id) VALUES (1)');

    let caughtError: unknown;
    try {
      // Tentar mudar o id=1 para 999 viola FK em orders.user_id
      await updateRows.handler({
        table: 'users',
        set: { id: 999 },
        where: { id: 1 },
        confirm: true,
      });
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeDefined();
    const err = caughtError as McpError;
    expect(err.code).toBeDefined();
    // CONSTRAINT_VIOLATION mapeado por wrapDbError (pgCode 23503)
    const data = err.data as { code?: string; pgCode?: string } | undefined;
    expect(data?.code).toBe('CONSTRAINT_VIOLATION');
    expect(data?.pgCode).toBe('23503');
  });

  it('where com null — IS NULL atualiza row com status NULL (D50)', async () => {
    // Inserir row com status = NULL
    await query("INSERT INTO public.users (name, status) VALUES ('NullStatus', NULL)");

    const result = (await updateRows.handler({
      table: 'users',
      set: { status: 'active' },
      where: { status: null },
      confirm: true,
    })) as { mode: string; affectedRows: number };

    expect(result.mode).toBe('executed');
    expect(result.affectedRows).toBeGreaterThanOrEqual(1);

    // Verificar que nao ha mais rows com status = NULL
    const r = await query<{ count: string }>(
      'SELECT count(*)::text AS count FROM public.users WHERE status IS NULL',
    );
    expect(Number(r.rows[0]!.count)).toBe(0);
  });

  it('rejeita TABLE_NOT_FOUND quando tabela nao existe', async () => {
    let caught: unknown;
    try {
      await updateRows.handler({
        table: 'no_such_table_xyz_update',
        set: { name: 'x' },
        where: { id: 1 },
        confirm: true,
      });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(McpError);
    expect((caught as McpError).data).toMatchObject({ code: 'TABLE_NOT_FOUND' });
  });

  it('preview com SET all-null — estimatedRows correto (regressao bug HIGH F02-E05)', async () => {
    // Cenario que disparava o bug antigo: SET so com null + WHERE com value.
    // O handler velho calculava nSetParams excluindo null, gerando placeholders errados
    // no whereSql passado para estimateAffected -> Postgres rejeitava com bind mismatch.
    // Apos refactor de buildUpdateSql (whereSql standalone), nao deve mais quebrar.
    let caught: unknown;
    let result: unknown;
    try {
      result = await updateRows.handler({
        table: 'users',
        set: { status: null },
        where: { name: 'Alice' },
        confirm: false,
      });
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeUndefined();
    const preview = result as { mode: string; estimatedRows: number };
    expect(preview.mode).toBe('preview');
    expect(preview.estimatedRows).toBe(1);

    // Garantia adicional: nada foi mutado em preview
    const r = await query<{ status: string | null }>(
      "SELECT status FROM public.users WHERE name = 'Alice'",
    );
    expect(r.rows[0]?.status).toBe('active');
  });
});
