/**
 * Builders de SQL para operacoes DML (INSERT, UPDATE, DELETE).
 *
 * Invariantes de seguranca:
 * - Identificadores (schema, table, colunas) sempre escapados via `escapeIdent`/`escapeQualifiedRef`
 * - Valores NUNCA interpolados em SQL — sempre passados como params `$N`
 * - `null` em WHERE gera `IS NULL` (sem param); `null` em SET/VALUES gera `$N` com valor null
 * - WHERE vazio retorna sql/params vazios — a rejeicao e responsabilidade do caller (Zod refine)
 */

import { escapeIdent, escapeQualifiedRef } from './identifier.js';

export type BuiltSql = {
  sql: string;
  params: ReadonlyArray<unknown>;
};

export type BuiltMutationSql = BuiltSql & {
  whereSql: string;
  whereParams: ReadonlyArray<unknown>;
};

/**
 * Converte um objeto `where` em clausula SQL sem a palavra-chave WHERE.
 * `null` gera `"col" IS NULL` (sem param); outros valores geram `"col" = $N`.
 * `startIndex` define o indice inicial para os placeholders $N.
 *
 * @returns `{ sql: '', params: [] }` quando `where` e vazio.
 */
function buildWhereClause(
  where: Record<string, unknown>,
  startIndex: number,
): { sql: string; params: ReadonlyArray<unknown> } {
  const entries = Object.entries(where);
  if (entries.length === 0) {
    return { sql: '', params: [] };
  }

  const parts: string[] = [];
  const params: unknown[] = [];
  let index = startIndex;

  for (const [key, value] of entries) {
    const col = escapeIdent(key);
    if (value === null) {
      parts.push(`${col} IS NULL`);
    } else {
      parts.push(`${col} = $${index}`);
      params.push(value);
      index++;
    }
  }

  return { sql: parts.join(' AND '), params };
}

/**
 * Monta SQL de INSERT.
 *
 * - `values = {}` gera `INSERT INTO ... DEFAULT VALUES [RETURNING ...]`
 * - `returning = ['*']` gera `RETURNING *`
 * - `returning = []` omite a clausula RETURNING
 * - `returning = ['id', 'name']` gera `RETURNING "id", "name"`
 */
export function buildInsertSql(
  schema: string,
  table: string,
  values: Record<string, unknown>,
  returning: ReadonlyArray<string>,
): BuiltSql {
  const ref = escapeQualifiedRef(schema, table);
  const entries = Object.entries(values);

  let sql: string;
  let params: unknown[];

  if (entries.length === 0) {
    sql = `INSERT INTO ${ref} DEFAULT VALUES`;
    params = [];
  } else {
    const cols = entries.map(([k]) => escapeIdent(k)).join(', ');
    const placeholders = entries.map((_, i) => `$${i + 1}`).join(', ');
    params = entries.map(([, v]) => v);
    sql = `INSERT INTO ${ref} (${cols}) VALUES (${placeholders})`;
  }

  if (returning.length > 0) {
    if (returning.length === 1 && returning[0] === '*') {
      sql += ' RETURNING *';
    } else {
      const cols = returning.map((c) => escapeIdent(c)).join(', ');
      sql += ` RETURNING ${cols}`;
    }
  }

  return { sql, params };
}

/**
 * Monta SQL de UPDATE com clausula SET e WHERE.
 *
 * - SQL interno do UPDATE usa placeholders `$1..$N` para SET, `$N+1..$M` para WHERE.
 * - `whereSql`/`whereParams` retornados sao **standalone** (placeholders $1..$K),
 *   prontos para reuso em `estimateAffected` sem renumeracao no caller.
 * - `null` em SET gera `"col" = $N` com null literal; `null` em WHERE gera `IS NULL`.
 */
export function buildUpdateSql(
  schema: string,
  table: string,
  set: Record<string, unknown>,
  where: Record<string, unknown>,
): BuiltMutationSql {
  const ref = escapeQualifiedRef(schema, table);
  const setEntries = Object.entries(set);

  // Monta SET — todos os valores vao para params (inclusive null)
  const setParts: string[] = [];
  const setParams: unknown[] = [];
  let index = 1;

  for (const [key, value] of setEntries) {
    setParts.push(`${escapeIdent(key)} = $${index}`);
    setParams.push(value);
    index++;
  }

  // WHERE com offset (para embutir no UPDATE) e standalone (para retorno publico).
  // Duas chamadas O(N) — params identicos, apenas a numeracao dos placeholders muda.
  const wcOffset = buildWhereClause(where, index);
  const wcStandalone = buildWhereClause(where, 1);

  const allParams = [...setParams, ...wcOffset.params];
  const setSql = setParts.join(', ');
  const wherePart = wcOffset.sql ? ` WHERE ${wcOffset.sql}` : '';
  const sql = `UPDATE ${ref} SET ${setSql}${wherePart}`;

  return {
    sql,
    params: allParams,
    whereSql: wcStandalone.sql,
    whereParams: wcStandalone.params,
  };
}

/**
 * Monta SQL de DELETE com clausula WHERE.
 *
 * `null` em WHERE gera `IS NULL`.
 * Retorna tambem `whereSql`/`whereParams` para reuso em `estimateAffected`.
 */
export function buildDeleteSql(
  schema: string,
  table: string,
  where: Record<string, unknown>,
): BuiltMutationSql {
  const ref = escapeQualifiedRef(schema, table);
  const { sql: whereSql, params: whereParams } = buildWhereClause(where, 1);

  const wherePart = whereSql ? ` WHERE ${whereSql}` : '';
  const sql = `DELETE FROM ${ref}${wherePart}`;

  return { sql, params: whereParams, whereSql, whereParams };
}
