import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { startPg, type PgHandle } from '../../helpers/postgres.js';
import { closePool } from '../../../src/db/pool.js';
import { query } from '../../../src/db/query.js';
import { tool as createTable } from '../../../src/tools/create-table.js';

type PreviewOutput = {
  mode: 'preview';
  sql: string;
  estimatedRows: number;
  warnings: string[];
};

type ExecutedOutput = {
  mode: 'executed';
  sql: string;
  affectedRows: number;
  durationMs: number;
  result?: unknown[];
};

let handle: PgHandle;

async function tableExists(schema: string, name: string): Promise<boolean> {
  const r = await query<{ count: string }>(
    `SELECT count(*)::text AS count FROM pg_class c
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = $1 AND c.relname = $2 AND c.relkind = 'r'`,
    [schema, name],
  );
  return Number(r.rows[0]!.count) > 0;
}

beforeAll(async () => {
  handle = await startPg('16');
  process.env.DATABASE_URL = handle.url;
  process.env.STATEMENT_TIMEOUT_MS = '5000';
  process.env.POOL_MAX = '5';

  // Tabela de referencia para tests de FK
  await query('CREATE TABLE public.parents (id serial PRIMARY KEY)');
}, 60_000);

afterAll(async () => {
  await closePool();
  if (handle) await handle.stop();
});

beforeEach(async () => {
  // Dropar tabelas criadas pelos tests para idempotencia
  await query(
    'DROP TABLE IF EXISTS public.simple_t, public.preview_t, public.composite_pk_t, public.children_t, public.if_exists_t, public.types_t CASCADE',
  );
});

describe('create_table tool', () => {
  it('Test 1 — happy path: cria tabela simples com PK e NOT NULL', async () => {
    const result = (await createTable.handler({
      name: 'simple_t',
      columns: [
        { name: 'id', type: 'serial', primary_key: true },
        { name: 'name', type: 'text', nullable: false },
      ],
      confirm: true,
    })) as ExecutedOutput;

    expect(result.mode).toBe('executed');
    expect(result.affectedRows).toBe(0);
    expect(result.sql).toContain('CREATE TABLE');
    expect(result.sql).toContain('"public"."simple_t"');

    const exists = await tableExists('public', 'simple_t');
    expect(exists).toBe(true);
  });

  it('Test 2 — preview NAO cria tabela (stop #3: defense-in-depth)', async () => {
    const before = await tableExists('public', 'preview_t');
    expect(before).toBe(false);

    const result = (await createTable.handler({
      name: 'preview_t',
      columns: [{ name: 'id', type: 'integer' }],
      confirm: false,
    })) as PreviewOutput;

    expect(result.mode).toBe('preview');
    expect(result.sql).toContain('CREATE TABLE');
    expect(result.sql).toContain('"public"."preview_t"');
    expect(result.estimatedRows).toBe(0);
    expect(Array.isArray(result.warnings)).toBe(true);

    // PROVA CRITICA: tabela NAO foi criada (stop condition #3)
    const after = await tableExists('public', 'preview_t');
    expect(after).toBe(false);
  });

  it('Test 3 — PK composta: clausula PRIMARY KEY separada com 2 colunas', async () => {
    const result = (await createTable.handler({
      name: 'composite_pk_t',
      columns: [
        { name: 'a', type: 'integer', primary_key: true },
        { name: 'b', type: 'integer', primary_key: true },
      ],
      confirm: true,
    })) as ExecutedOutput;

    expect(result.mode).toBe('executed');
    expect(result.sql).toContain('PRIMARY KEY ("a", "b")');

    // Verificar via pg_constraint que PK tem 2 colunas
    const r = await query<{ attcount: number }>(`
      SELECT array_length(conkey, 1) AS attcount
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = 'public'
        AND t.relname = 'composite_pk_t'
        AND c.contype = 'p'
    `);

    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]!.attcount).toBe(2);
  });

  it('Test 4 — FK CASCADE: cria tabela filha com FK referenciando parents', async () => {
    const result = (await createTable.handler({
      name: 'children_t',
      columns: [
        { name: 'id', type: 'serial', primary_key: true },
        {
          name: 'parent_id',
          type: 'integer',
          references: {
            table: 'parents',
            column: 'id',
            on_delete: 'CASCADE',
          },
        },
      ],
      confirm: true,
    })) as ExecutedOutput;

    expect(result.mode).toBe('executed');

    // Verificar FK com ON DELETE CASCADE via pg_constraint
    const r = await query<{ confdeltype: string }>(`
      SELECT c.confdeltype
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = 'public'
        AND t.relname = 'children_t'
        AND c.contype = 'f'
    `);

    expect(r.rows).toHaveLength(1);
    // 'c' = CASCADE em confdeltype
    expect(r.rows[0]!.confdeltype).toBe('c');
  });

  it('Test 5 — IF NOT EXISTS: re-criacao sem erro quando tabela ja existe', async () => {
    // Criar 1x
    await createTable.handler({
      name: 'if_exists_t',
      columns: [{ name: 'id', type: 'serial', primary_key: true }],
      confirm: true,
    });

    const existsBefore = await tableExists('public', 'if_exists_t');
    expect(existsBefore).toBe(true);

    // Chamar novamente com if_not_exists: true — nao deve lancar erro
    const result = (await createTable.handler({
      name: 'if_exists_t',
      columns: [{ name: 'id', type: 'serial', primary_key: true }],
      if_not_exists: true,
      confirm: true,
    })) as ExecutedOutput;

    expect(result.mode).toBe('executed');

    const existsAfter = await tableExists('public', 'if_exists_t');
    expect(existsAfter).toBe(true);
  });

  it('Test 6 — tipos comuns: text, integer, numeric, timestamptz, jsonb, boolean', async () => {
    const result = (await createTable.handler({
      name: 'types_t',
      columns: [
        { name: 't', type: 'text' },
        { name: 'i', type: 'integer' },
        { name: 'n', type: 'numeric(10,2)' },
        { name: 'ts', type: 'timestamptz' },
        { name: 'j', type: 'jsonb' },
        { name: 'b', type: 'boolean' },
      ],
      confirm: true,
    })) as ExecutedOutput;

    expect(result.mode).toBe('executed');

    // Verificar que cada coluna existe na pg_attribute com a ordem correta
    const r = await query<{ attname: string; attnum: number }>(`
      SELECT a.attname, a.attnum
      FROM pg_attribute a
      JOIN pg_class c ON c.oid = a.attrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname = 'types_t'
        AND a.attnum > 0
        AND NOT a.attisdropped
      ORDER BY a.attnum
    `);

    const colNames = r.rows.map((row) => row.attname);
    expect(colNames).toEqual(['t', 'i', 'n', 'ts', 'j', 'b']);

    // Verificar ordem (stop #7 — builder NAO deve reordenar colunas)
    for (let i = 0; i < r.rows.length; i++) {
      expect(r.rows[i]!.attnum).toBe(i + 1);
    }
  });

  it('Test 7 — tipo invalido: rejeita com erro de validateColumnType', async () => {
    await expect(
      createTable.handler({
        name: 'invalid_type_t',
        columns: [{ name: 'x', type: 'text; DROP TABLE' }],
        confirm: true,
      }),
    ).rejects.toThrow('Invalid column type');
  });

  it('Test 8 — preview com confirm:false preserva idempotencia em todos os cenarios', async () => {
    // Verificar multiplos casos de preview
    const scenarios = [
      { name: 'preview_t', columns: [{ name: 'id', type: 'integer' }] },
    ];

    for (const scenario of scenarios) {
      const existsBefore = await tableExists('public', scenario.name);

      await createTable.handler({ ...scenario, confirm: false });

      const existsAfter = await tableExists('public', scenario.name);
      // INVARIANTE: preview NAO cria
      expect(existsAfter).toBe(existsBefore);
      expect(existsAfter).toBe(false);
    }
  });
});
