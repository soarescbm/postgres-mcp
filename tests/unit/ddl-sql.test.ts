import { describe, it, expect } from 'vitest';
import {
  validateColumnType,
  validateOnDelete,
  buildCreateTable,
  buildAlterTable,
  buildDropTable,
  buildCreateIndex,
  buildDropIndex,
} from '../../src/db/ddl-sql.js';

// ─── validateColumnType ───────────────────────────────────────────────────────

describe('validateColumnType', () => {
  it('aceita tipo simples: text', () => {
    expect(() => validateColumnType('text')).not.toThrow();
  });

  it('aceita tipo com precisao: varchar(255)', () => {
    expect(() => validateColumnType('varchar(255)')).not.toThrow();
  });

  it('aceita tipo com precisao dupla: numeric(10,2)', () => {
    expect(() => validateColumnType('numeric(10,2)')).not.toThrow();
  });

  it('aceita tipo com espaco: timestamp with time zone', () => {
    expect(() => validateColumnType('timestamp with time zone')).not.toThrow();
  });

  it('aceita array unidimensional: text[]', () => {
    expect(() => validateColumnType('text[]')).not.toThrow();
  });

  it('aceita tipo customizado simples: my_enum', () => {
    expect(() => validateColumnType('my_enum')).not.toThrow();
  });

  // Stop condition #1 — type injection
  it('rejeita tipo com injecao de SQL (;)', () => {
    expect(() => validateColumnType('text; DROP TABLE')).toThrow('Invalid column type: text; DROP TABLE');
  });

  it('rejeita tipo com comentario SQL (--)', () => {
    expect(() => validateColumnType('text -- comment')).toThrow('Invalid column type');
  });

  it('rejeita tipo com aspas simples', () => {
    expect(() => validateColumnType("'text'")).toThrow('Invalid column type');
  });

  it('rejeita tipo vazio (nao comeca com letra)', () => {
    expect(() => validateColumnType('')).toThrow('Invalid column type');
  });

  it('rejeita type com newline em parens (regression F03-E06 MED)', () => {
    expect(() => validateColumnType('numeric(\n10,\n2)')).toThrow(/Invalid column type/);
  });

  it('rejeita type com tab em parens', () => {
    expect(() => validateColumnType('numeric(\t10,\t2)')).toThrow(/Invalid column type/);
  });

  it('continua aceitando numeric(10, 2) com espaco simples (sanity)', () => {
    expect(() => validateColumnType('numeric(10, 2)')).not.toThrow();
  });
});

// ─── validateOnDelete ─────────────────────────────────────────────────────────

describe('validateOnDelete', () => {
  it('aceita CASCADE', () => {
    expect(validateOnDelete('CASCADE')).toBe('CASCADE');
  });

  it('aceita SET NULL', () => {
    expect(validateOnDelete('SET NULL')).toBe('SET NULL');
  });

  it('aceita SET DEFAULT', () => {
    expect(validateOnDelete('SET DEFAULT')).toBe('SET DEFAULT');
  });

  it('aceita RESTRICT', () => {
    expect(validateOnDelete('RESTRICT')).toBe('RESTRICT');
  });

  it('aceita NO ACTION', () => {
    expect(validateOnDelete('NO ACTION')).toBe('NO ACTION');
  });

  it('rejeita lowercase cascade', () => {
    expect(() => validateOnDelete('cascade')).toThrow('Invalid ON DELETE action: cascade');
  });

  it('rejeita DELETE (nao e acao valida de ON DELETE)', () => {
    expect(() => validateOnDelete('DELETE')).toThrow('Invalid ON DELETE action: DELETE');
  });

  it('rejeita string vazia', () => {
    expect(() => validateOnDelete('')).toThrow('Invalid ON DELETE action');
  });
});

// ─── buildCreateTable ─────────────────────────────────────────────────────────

describe('buildCreateTable', () => {
  it('tabela simples com 1 coluna', () => {
    const { sql, params } = buildCreateTable({
      name: 't',
      schema: 'public',
      columns: [{ name: 'id', type: 'integer' }],
      ifNotExists: false,
    });
    expect(sql).toBe('CREATE TABLE "public"."t" ("id" integer)');
    expect(params).toEqual([]);
  });

  it('PK inline quando exatamente 1 coluna com primary_key: true', () => {
    const { sql } = buildCreateTable({
      name: 't',
      schema: 'public',
      columns: [{ name: 'id', type: 'serial', primary_key: true }],
      ifNotExists: false,
    });
    expect(sql).toContain('"id" serial PRIMARY KEY');
    expect(sql).not.toContain('PRIMARY KEY ("id")');
  });

  it('PK composta quando 2 colunas com primary_key: true', () => {
    const { sql } = buildCreateTable({
      name: 't',
      schema: 'public',
      columns: [
        { name: 'a', type: 'integer', primary_key: true },
        { name: 'b', type: 'integer', primary_key: true },
      ],
      ifNotExists: false,
    });
    expect(sql).toContain('PRIMARY KEY ("a", "b")');
    // colunas a e b nao devem ter PRIMARY KEY inline
    expect(sql).not.toMatch(/"a" integer PRIMARY KEY/);
  });

  it('NOT NULL quando nullable: false', () => {
    const { sql } = buildCreateTable({
      name: 't',
      schema: 'public',
      columns: [{ name: 'email', type: 'text', nullable: false }],
      ifNotExists: false,
    });
    expect(sql).toContain('"email" text NOT NULL');
  });

  it('DEFAULT raw interpolado diretamente', () => {
    const { sql } = buildCreateTable({
      name: 't',
      schema: 'public',
      columns: [{ name: 'status', type: 'text', default: "'active'" }],
      ifNotExists: false,
    });
    expect(sql).toContain("DEFAULT 'active'");
  });

  it('UNIQUE inline na coluna', () => {
    const { sql } = buildCreateTable({
      name: 't',
      schema: 'public',
      columns: [{ name: 'email', type: 'text', unique: true }],
      ifNotExists: false,
    });
    expect(sql).toContain('"email" text UNIQUE');
  });

  it('FK simples sem on_delete', () => {
    const { sql } = buildCreateTable({
      name: 't',
      schema: 'public',
      columns: [
        {
          name: 'user_id',
          type: 'integer',
          references: { table: 'users', column: 'id' },
        },
      ],
      ifNotExists: false,
    });
    expect(sql).toContain('REFERENCES "public"."users"("id")');
    expect(sql).not.toContain('ON DELETE');
  });

  it('FK com ON DELETE CASCADE', () => {
    const { sql } = buildCreateTable({
      name: 't',
      schema: 'public',
      columns: [
        {
          name: 'user_id',
          type: 'integer',
          references: { table: 'users', column: 'id', on_delete: 'CASCADE' },
        },
      ],
      ifNotExists: false,
    });
    expect(sql).toContain('ON DELETE CASCADE');
  });

  it('FK em schema diferente', () => {
    const { sql } = buildCreateTable({
      name: 't',
      schema: 'public',
      columns: [
        {
          name: 'org_id',
          type: 'integer',
          references: { table: 'orgs', column: 'id', schema: 'other' },
        },
      ],
      ifNotExists: false,
    });
    expect(sql).toContain('"other"."orgs"("id")');
  });

  it('IF NOT EXISTS emitido corretamente', () => {
    const { sql } = buildCreateTable({
      name: 't',
      schema: 'public',
      columns: [{ name: 'id', type: 'integer' }],
      ifNotExists: true,
    });
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS');
  });

  it('multiplos tipos em 1 tabela: text, integer, numeric, jsonb, boolean', () => {
    const { sql } = buildCreateTable({
      name: 'events',
      schema: 'public',
      columns: [
        { name: 'id', type: 'serial', primary_key: true },
        { name: 'label', type: 'text', nullable: false },
        { name: 'count', type: 'integer' },
        { name: 'price', type: 'numeric(10,2)' },
        { name: 'meta', type: 'jsonb' },
        { name: 'active', type: 'boolean', default: 'true' },
      ],
      ifNotExists: false,
    });
    expect(sql).toContain('numeric(10,2)');
    expect(sql).toContain('jsonb');
    expect(sql).toContain('DEFAULT true');
  });

  // Stop condition #2 — identifier injection
  it('Stop #2: schema e table com aspas internas sao corretamente quoted', () => {
    const { sql } = buildCreateTable({
      name: 'my"table',
      schema: 'my"schema',
      columns: [{ name: 'id', type: 'integer' }],
      ifNotExists: false,
    });
    expect(sql).toContain('"my""schema"."my""table"');
  });

  it('coluna com primary_key e unique simultaneamente: UNIQUE nao duplicado com PK inline', () => {
    const { sql } = buildCreateTable({
      name: 't',
      schema: 'public',
      columns: [{ name: 'id', type: 'serial', primary_key: true, unique: true }],
      ifNotExists: false,
    });
    // Quando ha PK inline, UNIQUE nao deve ser emitido (PK ja implica unicidade)
    expect(sql).toContain('PRIMARY KEY');
    // UNIQUE nao deve aparecer na coluna (nao duplicar implicacao de PK)
    const colPart = sql.replace('CREATE TABLE "public"."t" (', '').replace(')', '');
    expect(colPart.match(/UNIQUE/g) ?? []).toHaveLength(0);
  });

  // Stop condition #1 — type injection via validateColumnType
  it('Stop #1: tipo invalido com injecao lanca erro', () => {
    expect(() =>
      buildCreateTable({
        name: 't',
        schema: 'public',
        columns: [{ name: 'x', type: 'text; DROP TABLE users--' }],
        ifNotExists: false,
      }),
    ).toThrow('Invalid column type');
  });

  // Stop condition #7 — order preservation
  it('Stop #7: colunas preservam ordem de definicao [a, b, c]', () => {
    const { sql } = buildCreateTable({
      name: 't',
      schema: 'public',
      columns: [
        { name: 'a', type: 'text' },
        { name: 'b', type: 'integer' },
        { name: 'c', type: 'boolean' },
      ],
      ifNotExists: false,
    });
    const aPos = sql.indexOf('"a"');
    const bPos = sql.indexOf('"b"');
    const cPos = sql.indexOf('"c"');
    expect(aPos).toBeLessThan(bPos);
    expect(bPos).toBeLessThan(cPos);
  });
});

// ─── buildAlterTable ──────────────────────────────────────────────────────────

describe('buildAlterTable', () => {
  it('add_column minimal', () => {
    const { sql, params } = buildAlterTable({
      table: 't',
      schema: 'public',
      action: { type: 'add_column', column: 'x', data_type: 'text' },
    });
    expect(sql).toBe('ALTER TABLE "public"."t" ADD COLUMN "x" text');
    expect(params).toEqual([]);
  });

  it('add_column NOT NULL e DEFAULT', () => {
    const { sql } = buildAlterTable({
      table: 't',
      schema: 'public',
      action: { type: 'add_column', column: 'x', data_type: 'text', nullable: false, default: "'foo'" },
    });
    expect(sql).toContain('ADD COLUMN "x" text NOT NULL');
    expect(sql).toContain("DEFAULT 'foo'");
  });

  it('add_column com tipo invalido lanca erro', () => {
    expect(() =>
      buildAlterTable({
        table: 't',
        schema: 'public',
        action: { type: 'add_column', column: 'x', data_type: 'text; DROP' },
      }),
    ).toThrow('Invalid column type');
  });

  it('drop_column simples', () => {
    const { sql } = buildAlterTable({
      table: 't',
      schema: 'public',
      action: { type: 'drop_column', column: 'x' },
    });
    expect(sql).toBe('ALTER TABLE "public"."t" DROP COLUMN "x"');
  });

  it('drop_column com cascade: true', () => {
    const { sql } = buildAlterTable({
      table: 't',
      schema: 'public',
      action: { type: 'drop_column', column: 'x', cascade: true },
    });
    expect(sql).toContain('DROP COLUMN "x" CASCADE');
  });

  it('drop_column cascade: false nao emite CASCADE', () => {
    const { sql } = buildAlterTable({
      table: 't',
      schema: 'public',
      action: { type: 'drop_column', column: 'x', cascade: false },
    });
    expect(sql).not.toContain('CASCADE');
  });

  it('rename_column', () => {
    const { sql } = buildAlterTable({
      table: 't',
      schema: 'public',
      action: { type: 'rename_column', from: 'old_name', to: 'new_name' },
    });
    expect(sql).toBe('ALTER TABLE "public"."t" RENAME COLUMN "old_name" TO "new_name"');
  });

  it('set_default com valor', () => {
    const { sql } = buildAlterTable({
      table: 't',
      schema: 'public',
      action: { type: 'set_default', column: 'x', default: '42' },
    });
    expect(sql).toContain('ALTER COLUMN "x" SET DEFAULT 42');
  });

  it('set_default sem valor gera DROP DEFAULT', () => {
    const { sql } = buildAlterTable({
      table: 't',
      schema: 'public',
      action: { type: 'set_default', column: 'x' },
    });
    expect(sql).toContain('ALTER COLUMN "x" DROP DEFAULT');
  });

  it('set_nullable: true gera DROP NOT NULL', () => {
    const { sql } = buildAlterTable({
      table: 't',
      schema: 'public',
      action: { type: 'set_nullable', column: 'x', nullable: true },
    });
    expect(sql).toContain('ALTER COLUMN "x" DROP NOT NULL');
  });

  it('set_nullable: false gera SET NOT NULL', () => {
    const { sql } = buildAlterTable({
      table: 't',
      schema: 'public',
      action: { type: 'set_nullable', column: 'x', nullable: false },
    });
    expect(sql).toContain('ALTER COLUMN "x" SET NOT NULL');
  });

  // Stop #2: identifier injection em schema/table
  it('schema e table com aspas internas sao corretamente quoted em ALTER', () => {
    const { sql } = buildAlterTable({
      table: 'my"table',
      schema: 'my"schema',
      action: { type: 'drop_column', column: 'x' },
    });
    expect(sql).toContain('"my""schema"."my""table"');
  });
});

// ─── buildDropTable ───────────────────────────────────────────────────────────

describe('buildDropTable', () => {
  it('DROP TABLE simples', () => {
    const { sql, params } = buildDropTable({ table: 't', schema: 'public', cascade: false, ifExists: false });
    expect(sql).toBe('DROP TABLE "public"."t"');
    expect(params).toEqual([]);
  });

  it('DROP TABLE CASCADE', () => {
    const { sql } = buildDropTable({ table: 't', schema: 'public', cascade: true, ifExists: false });
    expect(sql).toContain('CASCADE');
    expect(sql).not.toContain('IF EXISTS');
  });

  it('DROP TABLE IF EXISTS', () => {
    const { sql } = buildDropTable({ table: 't', schema: 'public', cascade: false, ifExists: true });
    expect(sql).toContain('IF EXISTS');
    expect(sql).not.toContain('CASCADE');
  });

  it('DROP TABLE IF EXISTS CASCADE (ambos)', () => {
    const { sql } = buildDropTable({ table: 't', schema: 'public', cascade: true, ifExists: true });
    expect(sql).toBe('DROP TABLE IF EXISTS "public"."t" CASCADE');
  });
});

// ─── buildCreateIndex ─────────────────────────────────────────────────────────

describe('buildCreateIndex', () => {
  it('indice simples com auto-nome', () => {
    const { sql, params } = buildCreateIndex({
      table: 't',
      schema: 'public',
      columns: ['a'],
      unique: false,
      method: 'btree',
    });
    expect(sql).toBe('CREATE INDEX "idx_t_a" ON "public"."t" USING btree ("a")');
    expect(params).toEqual([]);
  });

  it('UNIQUE index', () => {
    const { sql } = buildCreateIndex({
      table: 't',
      schema: 'public',
      columns: ['email'],
      unique: true,
      method: 'btree',
    });
    expect(sql).toContain('CREATE UNIQUE INDEX');
  });

  it('indice composto com auto-nome', () => {
    const { sql } = buildCreateIndex({
      table: 't',
      schema: 'public',
      columns: ['a', 'b'],
      unique: false,
      method: 'btree',
    });
    expect(sql).toContain('"idx_t_a_b"');
    expect(sql).toContain('"a", "b"');
  });

  it('custom name e respeitado', () => {
    const { sql } = buildCreateIndex({
      table: 't',
      schema: 'public',
      columns: ['x'],
      unique: false,
      name: 'my_custom_idx',
      method: 'btree',
    });
    expect(sql).toContain('"my_custom_idx"');
  });

  it('auto-nome sanitiza caracteres invalidos', () => {
    const { sql } = buildCreateIndex({
      table: 'my-table',
      schema: 'public',
      columns: ['my col'],
      unique: false,
      method: 'btree',
    });
    // O nome do indice (entre as primeiras aspas apos CREATE INDEX) nao deve ter '-' nem ' '
    const match = sql.match(/CREATE (?:UNIQUE )?INDEX "([^"]+)"/);
    expect(match).not.toBeNull();
    const indexName = match![1]!;
    expect(indexName).not.toContain('-');
    expect(indexName).not.toContain(' ');
    // nome sanitizado comeca com idx_
    expect(indexName).toMatch(/^idx_[a-zA-Z0-9_]+$/);
  });

  it('auto-nome truncado em 63 chars', () => {
    const longTable = 'a'.repeat(40);
    const longCol = 'b'.repeat(40);
    const { sql } = buildCreateIndex({
      table: longTable,
      schema: 'public',
      columns: [longCol],
      unique: false,
      method: 'btree',
    });
    // extrair o nome do indice entre aspas
    const match = sql.match(/"([^"]+)"/);
    expect(match).not.toBeNull();
    expect(match![1]!.length).toBeLessThanOrEqual(63);
  });

  it('colunas compostas todas escapadas', () => {
    const { sql } = buildCreateIndex({
      table: 't',
      schema: 'public',
      columns: ['col_a', 'col_b', 'col_c'],
      unique: false,
      method: 'btree',
    });
    expect(sql).toContain('"col_a", "col_b", "col_c"');
  });
});

// ─── buildDropIndex ───────────────────────────────────────────────────────────

describe('buildDropIndex', () => {
  it('DROP INDEX simples', () => {
    const { sql, params } = buildDropIndex({ name: 'idx_t_a', schema: 'public', ifExists: false });
    expect(sql).toBe('DROP INDEX "public"."idx_t_a"');
    expect(params).toEqual([]);
  });

  it('DROP INDEX IF EXISTS', () => {
    const { sql } = buildDropIndex({ name: 'idx_t_a', schema: 'public', ifExists: true });
    expect(sql).toBe('DROP INDEX IF EXISTS "public"."idx_t_a"');
  });
});
