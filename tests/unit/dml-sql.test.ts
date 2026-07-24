import { describe, it, expect } from 'vitest';
import { buildInsertSql, buildUpdateSql, buildDeleteSql } from '../../src/db/dml-sql.js';

// buildWhereClause e helper interno — testado indiretamente via builders publicos,
// mas com cenarios que exercitam todos os seus branches.

describe('buildInsertSql', () => {
  it('insere uma coluna com RETURNING *', () => {
    const { sql, params } = buildInsertSql('public', 't', { name: 'alice' }, ['*']);
    expect(sql).toBe('INSERT INTO "public"."t" ("name") VALUES ($1) RETURNING *');
    expect(params).toEqual(['alice']);
  });

  it('insere multiplas colunas com params na ordem correta', () => {
    const { sql, params } = buildInsertSql('public', 't', { name: 'alice', age: 30 }, ['id']);
    expect(sql).toBe('INSERT INTO "public"."t" ("name", "age") VALUES ($1, $2) RETURNING "id"');
    expect(params).toEqual(['alice', 30]);
  });

  it('values vazio gera DEFAULT VALUES com RETURNING *', () => {
    const { sql, params } = buildInsertSql('public', 't', {}, ['*']);
    expect(sql).toBe('INSERT INTO "public"."t" DEFAULT VALUES RETURNING *');
    expect(params).toEqual([]);
  });

  it('values vazio gera DEFAULT VALUES sem RETURNING quando returning e vazio', () => {
    const { sql, params } = buildInsertSql('public', 't', {}, []);
    expect(sql).toBe('INSERT INTO "public"."t" DEFAULT VALUES');
    expect(params).toEqual([]);
  });

  it('null em values gera $N com valor null (nao IS NULL)', () => {
    const { sql, params } = buildInsertSql('public', 't', { col: null }, ['*']);
    expect(sql).toBe('INSERT INTO "public"."t" ("col") VALUES ($1) RETURNING *');
    expect(params).toEqual([null]);
  });

  it('returning vazio omite clausula RETURNING', () => {
    const { sql } = buildInsertSql('public', 't', { x: 1 }, []);
    expect(sql).not.toContain('RETURNING');
  });

  it('returning com multiplas colunas gera identifiers escapados', () => {
    const { sql } = buildInsertSql('public', 't', { x: 1 }, ['id', 'created_at']);
    expect(sql).toContain('RETURNING "id", "created_at"');
  });

  it('schema e table com aspas internas sao escapados corretamente', () => {
    const { sql } = buildInsertSql('my"schema', 'my"table', { x: 1 }, ['*']);
    expect(sql).toContain('"my""schema"."my""table"');
  });

  it('coluna com aspas internas e escapada corretamente', () => {
    const { sql } = buildInsertSql('public', 't', { 'col"name': 1 }, []);
    expect(sql).toContain('"col""name"');
  });
});

describe('buildUpdateSql', () => {
  it('SET uma coluna + WHERE uma coluna — params em ordem correta', () => {
    const { sql, params } = buildUpdateSql('public', 't', { name: 'bob' }, { id: 1 });
    expect(sql).toBe('UPDATE "public"."t" SET "name" = $1 WHERE "id" = $2');
    expect(params).toEqual(['bob', 1]);
  });

  it('SET 2 colunas + WHERE 2 colunas — indices corretos', () => {
    const { sql, params } = buildUpdateSql(
      'public', 't',
      { name: 'bob', age: 25 },
      { id: 1, status: 'active' },
    );
    expect(sql).toBe(
      'UPDATE "public"."t" SET "name" = $1, "age" = $2 WHERE "id" = $3 AND "status" = $4',
    );
    expect(params).toEqual(['bob', 25, 1, 'active']);
  });

  it('null em SET gera $N com valor null (nao IS NULL)', () => {
    const { sql, params } = buildUpdateSql('public', 't', { deleted_at: null }, { id: 1 });
    expect(sql).toBe('UPDATE "public"."t" SET "deleted_at" = $1 WHERE "id" = $2');
    expect(params).toEqual([null, 1]);
  });

  it('null em WHERE gera IS NULL (sem param adicional)', () => {
    const { sql, params } = buildUpdateSql('public', 't', { name: 'x' }, { deleted_at: null });
    expect(sql).toBe('UPDATE "public"."t" SET "name" = $1 WHERE "deleted_at" IS NULL');
    expect(params).toEqual(['x']);
  });

  it('whereSql e standalone ($1..$M) para reuso direto em estimateAffected', () => {
    const { whereSql, whereParams } = buildUpdateSql(
      'public', 't',
      { name: 'bob' },
      { id: 1, deleted_at: null },
    );
    // whereSql standalone — placeholders comecam em $1, nao em $N+1 (apos SET)
    expect(whereSql).toBe('"id" = $1 AND "deleted_at" IS NULL');
    expect(whereParams).toEqual([1]);
  });

  it('whereSql standalone funciona mesmo com SET all-null (regressao bug HIGH F02-E05)', () => {
    const { sql, params, whereSql, whereParams } = buildUpdateSql(
      'public', 't',
      { deleted_at: null, archived: null },
      { id: 7 },
    );
    // SQL completo: SET vai $1..$2, WHERE em $3
    expect(sql).toBe('UPDATE "public"."t" SET "deleted_at" = $1, "archived" = $2 WHERE "id" = $3');
    expect(params).toEqual([null, null, 7]);
    // whereSql standalone: $1, com whereParams independente de setParams
    expect(whereSql).toBe('"id" = $1');
    expect(whereParams).toEqual([7]);
  });

  it('WHERE vazio produz whereSql vazio (guard e responsabilidade do Zod refine)', () => {
    const { sql, whereSql, whereParams } = buildUpdateSql('public', 't', { x: 1 }, {});
    expect(sql).toBe('UPDATE "public"."t" SET "x" = $1');
    expect(whereSql).toBe('');
    expect(whereParams).toEqual([]);
  });

  it('schema e table escapados corretamente', () => {
    const { sql } = buildUpdateSql('my"schema', 'my"table', { x: 1 }, { id: 1 });
    expect(sql).toContain('"my""schema"."my""table"');
  });
});

describe('buildDeleteSql', () => {
  it('DELETE com WHERE uma coluna', () => {
    const { sql, params } = buildDeleteSql('public', 't', { id: 1 });
    expect(sql).toBe('DELETE FROM "public"."t" WHERE "id" = $1');
    expect(params).toEqual([1]);
  });

  it('DELETE com WHERE 2 colunas + null mix', () => {
    const { sql, params } = buildDeleteSql('public', 't', { id: 1, deleted_at: null });
    expect(sql).toBe('DELETE FROM "public"."t" WHERE "id" = $1 AND "deleted_at" IS NULL');
    expect(params).toEqual([1]);
  });

  it('whereSql e consistente com a parte WHERE do sql', () => {
    const { sql, whereSql, whereParams } = buildDeleteSql('public', 't', { id: 5 });
    expect(sql).toContain(whereSql);
    expect(whereParams).toEqual([5]);
  });

  it('WHERE vazio produz sql sem WHERE (guard e responsabilidade do Zod refine)', () => {
    const { sql, whereSql } = buildDeleteSql('public', 't', {});
    expect(sql).toBe('DELETE FROM "public"."t"');
    expect(whereSql).toBe('');
  });

  it('params de DELETE sao identicos a whereParams', () => {
    const result = buildDeleteSql('public', 't', { id: 7, name: 'x' });
    expect(result.params).toEqual(result.whereParams);
  });
});

// Testes de buildWhereClause via builders — cenarios que exercitam o helper interno
describe('buildWhereClause (via builders — cenarios de seguranca e indices)', () => {
  it('where vazio retorna sql vazio e params vazios', () => {
    const { sql, params } = buildDeleteSql('public', 't', {});
    expect(sql).toBe('DELETE FROM "public"."t"');
    expect(params).toEqual([]);
  });

  it('where com 1 coluna startIndex=1 — placeholder correto', () => {
    const { whereSql, whereParams } = buildDeleteSql('public', 't', { id: 1 });
    expect(whereSql).toBe('"id" = $1');
    expect(whereParams).toEqual([1]);
  });

  it('where multi-coluna — placeholders em sequencia', () => {
    const { whereSql, whereParams } = buildDeleteSql('public', 't', { id: 1, name: 'a' });
    expect(whereSql).toBe('"id" = $1 AND "name" = $2');
    expect(whereParams).toEqual([1, 'a']);
  });

  it('where com null — gera IS NULL, sem param', () => {
    const { whereSql, whereParams } = buildDeleteSql('public', 't', { deleted_at: null });
    expect(whereSql).toBe('"deleted_at" IS NULL');
    expect(whereParams).toEqual([]);
  });

  it('where com mix null + value — null nao consome placeholder', () => {
    const { whereSql, whereParams } = buildDeleteSql('public', 't', { id: 1, deleted_at: null });
    expect(whereSql).toBe('"id" = $1 AND "deleted_at" IS NULL');
    expect(whereParams).toEqual([1]);
  });

  it('placeholders do UPDATE: SET em $1..$N, WHERE embutido em $N+1..$M', () => {
    const { sql, whereSql } = buildUpdateSql('public', 't', { a: 1, b: 2 }, { id: 3 });
    // SQL completo do UPDATE preserva offset interno (SET $1,$2 e WHERE $3)
    expect(sql).toBe('UPDATE "public"."t" SET "a" = $1, "b" = $2 WHERE "id" = $3');
    // mas o whereSql retornado e standalone ($1) para reuso em estimateAffected
    expect(whereSql).toBe('"id" = $1');
  });

  it('stop #4 — chave com aspas internas e escapada (sem injecao de SQL)', () => {
    // D.50 + spec §6 stop #4: key maliciosa deve ser quoted, nao executada como SQL
    const { whereSql } = buildDeleteSql('public', 't', { 'evil"col': 1 });
    // escapeIdent duplica as aspas internas: 'evil"col' -> '"evil""col"'
    expect(whereSql).toBe('"evil""col" = $1');
    expect(whereSql).not.toContain('DROP');
    expect(whereSql).not.toContain(';');
  });
});
