import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  formatColumn,
  formatConstraint,
  formatIndex,
  findRequiredColumns,
  findDependentViews,
  findIndexDetails,
} from '../../src/db/catalog.js';

vi.mock('../../src/db/query.js', () => ({
  query: vi.fn(),
}));

import { query } from '../../src/db/query.js';

describe('formatColumn', () => {
  it('passes through a typical row', () => {
    const result = formatColumn({
      name: 'id',
      type: 'uuid',
      nullable: false,
      default: 'gen_random_uuid()',
      position: 1,
    });
    expect(result).toEqual({
      name: 'id',
      type: 'uuid',
      nullable: false,
      default: 'gen_random_uuid()',
      position: 1,
    });
  });

  it('converts string position to number', () => {
    const result = formatColumn({
      name: 'x',
      type: 'int',
      nullable: true,
      default: null,
      position: '5',
    });
    expect(result.position).toBe(5);
    expect(typeof result.position).toBe('number');
  });

  it('preserves null default', () => {
    const result = formatColumn({
      name: 'x',
      type: 'text',
      nullable: true,
      default: null,
      position: 2,
    });
    expect(result.default).toBeNull();
  });
});

describe('formatConstraint', () => {
  it('preserves PRIMARY KEY shape', () => {
    const result = formatConstraint({
      name: 'users_pkey',
      type: 'PRIMARY KEY',
      columns: ['id'],
    });
    expect(result).toEqual({
      name: 'users_pkey',
      type: 'PRIMARY KEY',
      columns: ['id'],
    });
    expect(result.definition).toBeUndefined();
  });

  it('includes definition for CHECK', () => {
    const result = formatConstraint({
      name: 'users_email_check',
      type: 'CHECK',
      columns: ['email'],
      definition: "CHECK ((email ~~ '%@%'::text))",
    });
    expect(result.definition).toBe("CHECK ((email ~~ '%@%'::text))");
  });

  it('drops undefined/null definition', () => {
    const result = formatConstraint({
      name: 'x',
      type: 'UNIQUE',
      columns: ['a', 'b'],
      definition: null,
    });
    expect(result.definition).toBeUndefined();
  });
});

describe('formatIndex', () => {
  it('passes through a btree index', () => {
    const result = formatIndex({
      name: 'idx_users_email',
      columns: ['email'],
      unique: true,
      method: 'btree',
    });
    expect(result).toEqual({
      name: 'idx_users_email',
      columns: ['email'],
      unique: true,
      method: 'btree',
    });
  });

  it('preserves composite column order', () => {
    const result = formatIndex({
      name: 'idx_a_b',
      columns: ['a', 'b'],
      unique: false,
      method: 'btree',
    });
    expect(result.columns).toEqual(['a', 'b']);
  });
});

describe('findRequiredColumns', () => {
  const mockQuery = vi.mocked(query);

  beforeEach(() => {
    mockQuery.mockReset();
  });

  it('retorna 2 colunas NOT NULL com hasDefault correto', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        { name: 'id', has_default: true },
        { name: 'email', has_default: false },
      ],
      rowCount: 2,
      fields: [],
    });

    const result = await findRequiredColumns(12345);

    expect(result).toEqual([
      { name: 'id', hasDefault: true },
      { name: 'email', hasDefault: false },
    ]);
  });

  it('retorna array vazio quando nao ha colunas NOT NULL', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [],
      rowCount: 0,
      fields: [],
    });

    const result = await findRequiredColumns(99999);

    expect(result).toEqual([]);
  });

  it('colunas dropadas sao ignoradas (filtro no SQL via attisdropped)', async () => {
    // O filtro `NOT a.attisdropped` esta no SQL — o mock retorna so o que o Postgres retornaria:
    // apenas as colunas nao dropadas. Este teste verifica que o mapeamento funciona
    // quando o Postgres ja filtrou as dropadas (incluindo nomes de colunas que foram renomeadas).
    mockQuery.mockResolvedValueOnce({
      rows: [
        { name: 'name', has_default: false },
      ],
      rowCount: 1,
      fields: [],
    });

    const result = await findRequiredColumns(54321);

    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({ name: 'name', hasDefault: false });
  });

  it('mapeia has_default (snake_case do Postgres) para hasDefault (camelCase)', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        { name: 'created_at', has_default: true },
        { name: 'status', has_default: false },
      ],
      rowCount: 2,
      fields: [],
    });

    const result = await findRequiredColumns(11111);

    expect(result[0]).toHaveProperty('hasDefault', true);
    expect(result[1]).toHaveProperty('hasDefault', false);
    // Confirma que has_default (raw) nao e exposto
    expect(result[0]).not.toHaveProperty('has_default');
  });

  it('passa o oid como parametro para a query', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0, fields: [] });

    await findRequiredColumns(42);

    expect(mockQuery).toHaveBeenCalledOnce();
    const [_sql, params] = mockQuery.mock.calls[0]!;
    expect(params).toEqual([42]);
  });

  it('SQL contem filtros criticos (attnotnull, attisdropped, $1::oid)', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0, fields: [] });

    await findRequiredColumns(42);

    const [sql] = mockQuery.mock.calls[0]!;
    // Filtros nao-negociaveis: se removidos por refactor, este test detecta
    expect(sql).toContain('attnotnull');
    expect(sql).toContain('attisdropped');
    expect(sql).toContain('$1::oid');
    expect(sql).toContain('pg_attrdef');
  });
});

describe('findDependentViews', () => {
  const mockQuery = vi.mocked(query);

  beforeEach(() => {
    mockQuery.mockReset();
  });

  it('retorna 1 view dependente', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ schema: 'public', name: 'v_summary', kind: 'view' }],
      rowCount: 1,
      fields: [],
    });

    const result = await findDependentViews(12345);

    expect(result).toEqual([{ schema: 'public', name: 'v_summary', kind: 'view' }]);
  });

  it('retorna view e materialized view quando ambas dependem da tabela', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        { schema: 'public', name: 'mv_cache', kind: 'materialized_view' },
        { schema: 'public', name: 'v_active', kind: 'view' },
      ],
      rowCount: 2,
      fields: [],
    });

    const result = await findDependentViews(99);

    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({ schema: 'public', name: 'mv_cache', kind: 'materialized_view' });
    expect(result[1]).toEqual({ schema: 'public', name: 'v_active', kind: 'view' });
  });

  it('retorna array vazio quando nao ha dependencias', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0, fields: [] });

    const result = await findDependentViews(777);

    expect(result).toEqual([]);
  });

  it('passa o oid como parametro $1', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0, fields: [] });

    await findDependentViews(42);

    const [_sql, params] = mockQuery.mock.calls[0]!;
    expect(params).toEqual([42]);
  });

  it('SQL contem markers criticos (pg_depend, pg_rewrite, deptype)', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0, fields: [] });

    await findDependentViews(1);

    const [sql] = mockQuery.mock.calls[0]!;
    expect(sql).toContain('pg_depend');
    expect(sql).toContain('pg_rewrite');
    expect(sql).toContain("deptype = 'n'");
    expect(sql).toContain('$1::oid');
  });
});

describe('findIndexDetails', () => {
  const mockQuery = vi.mocked(query);

  beforeEach(() => {
    mockQuery.mockReset();
  });

  it('retorna indice normal (nao PK, nao UNIQUE)', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ indrelid: 1001, indisprimary: false, indisunique: false }],
      rowCount: 1,
      fields: [],
    });

    const result = await findIndexDetails('public', 'idx_users_email');

    expect(result).toEqual({ indrelid: 1001, indisprimary: false, indisunique: false });
  });

  it('retorna indice PK (indisprimary: true)', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ indrelid: 2002, indisprimary: true, indisunique: true }],
      rowCount: 1,
      fields: [],
    });

    const result = await findIndexDetails('public', 'users_pkey');

    expect(result).not.toBeNull();
    expect(result!.indisprimary).toBe(true);
    expect(result!.indisunique).toBe(true);
    expect(result!.indrelid).toBe(2002);
  });

  it('retorna indice UNIQUE (indisunique: true, nao PK)', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ indrelid: 3003, indisprimary: false, indisunique: true }],
      rowCount: 1,
      fields: [],
    });

    const result = await findIndexDetails('public', 'users_email_key');

    expect(result).not.toBeNull();
    expect(result!.indisprimary).toBe(false);
    expect(result!.indisunique).toBe(true);
  });

  it('retorna null quando o indice nao existe', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0, fields: [] });

    const result = await findIndexDetails('public', 'idx_nonexistent');

    expect(result).toBeNull();
  });

  it('passa schema e nome como parametros $1 e $2', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0, fields: [] });

    await findIndexDetails('myschema', 'my_idx');

    const [_sql, params] = mockQuery.mock.calls[0]!;
    expect(params).toEqual(['myschema', 'my_idx']);
  });

  it('SQL contem markers criticos (pg_index, indisprimary)', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0, fields: [] });

    await findIndexDetails('public', 'some_idx');

    const [sql] = mockQuery.mock.calls[0]!;
    expect(sql).toContain('pg_index');
    expect(sql).toContain('indisprimary');
    expect(sql).toContain('indisunique');
    expect(sql).toContain('$1');
    expect(sql).toContain('$2');
  });
});
