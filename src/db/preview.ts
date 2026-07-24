/**
 * Helpers de preview para tools de mutacao.
 * Todos sao read-only por construcao: usam EXPLAIN (nao EXPLAIN ANALYZE),
 * COUNT(*) e pg_catalog — nenhum deles muta o banco.
 */

import { query } from './query.js';
import { escapeQualifiedRef } from './identifier.js';

/**
 * Retorna o plano de execucao do SQL fornecido no formato JSON do Postgres.
 * Adiciona automaticamente `EXPLAIN (FORMAT JSON)` — NAO passe SQL que ja
 * comeca com EXPLAIN.
 *
 * @throws {Error} se o SQL fornecido ja comecar com EXPLAIN
 * @throws {Error} se a resposta do Postgres nao contiver a coluna "QUERY PLAN"
 */
export async function previewPlan(
  sql: string,
  params: ReadonlyArray<unknown>,
): Promise<object> {
  if (/^explain\b/i.test(sql.trim())) {
    throw new Error('Pass raw SQL — previewPlan adds EXPLAIN automatically');
  }
  const explainSql = `EXPLAIN (FORMAT JSON) ${sql}`;
  const result = await query<Record<string, unknown>>(explainSql, params);
  // EXPLAIN (FORMAT JSON) retorna 1 row com 1 coluna nomeada literalmente "QUERY PLAN"
  // (estavel desde Postgres 8.4). Acessar por nome (em vez de Object.values()[0])
  // documenta a expectativa e falha alto se o shape mudar.
  const plan = result.rows[0]?.['QUERY PLAN'];
  if (plan === undefined) {
    throw new Error('previewPlan: coluna "QUERY PLAN" ausente na resposta do EXPLAIN');
  }
  return plan as object;
}

/**
 * Estima quantas linhas serao afetadas por uma operacao em `schema.table`
 * que filtra com `where` (clausula WHERE sem a palavra-chave WHERE).
 *
 * SEGURANCA — `where` NAO e sanitizado e e concatenado literalmente no SQL.
 * Deve ser construido pela tool (where-builder controlado), JAMAIS interpolado
 * a partir de input de usuario final. Para valores use placeholders `$N`
 * (passados em `params`); para identifiers use `escapeIdent` no caller antes
 * de montar o `where`.
 *
 * Contagem: `count(*)::bigint` -> int8 (OID 20). O parser registrado em
 * `pool.ts` ja converte para `Number` e emite warning em stderr quando o valor
 * excede `Number.MAX_SAFE_INTEGER` (~9 quadrilhoes). Suficiente para qualquer
 * dataset realistico de dev/local.
 */
export async function estimateAffected(
  schema: string,
  table: string,
  where: string,
  params: ReadonlyArray<unknown>,
): Promise<number> {
  const ref = escapeQualifiedRef(schema, table);
  const wherePart = where ? ` WHERE ${where}` : '';
  const sql = `SELECT count(*)::bigint AS count FROM ${ref}${wherePart}`;
  const result = await query<{ count: number }>(sql, params);
  return Number(result.rows[0]!.count);
}

/**
 * Lista todas as tabelas que possuem foreign keys apontando para `schema.table`.
 * Retorna array vazio se nenhuma FK aponta para a tabela, ou se a tabela nao
 * existe no catalogo.
 */
export async function listAffectedDependencies(
  schema: string,
  table: string,
): Promise<Array<{ schema: string; table: string; constraintName: string }>> {
  const sql = `
    SELECT n.nspname           AS schema,
           c.relname           AS table,
           con.conname         AS constraint_name
      FROM pg_catalog.pg_constraint con
      JOIN pg_catalog.pg_class c
        ON c.oid = con.conrelid
      JOIN pg_catalog.pg_namespace n
        ON n.oid = c.relnamespace
     WHERE con.confrelid = (
             SELECT c2.oid
               FROM pg_catalog.pg_class c2
               JOIN pg_catalog.pg_namespace n2
                 ON n2.oid = c2.relnamespace
              WHERE n2.nspname = $1
                AND c2.relname = $2
           )
       AND con.contype = 'f'
     ORDER BY n.nspname, c.relname
  `;
  const result = await query<{
    schema: string;
    table: string;
    constraint_name: string;
  }>(sql, [schema, table]);

  return result.rows.map((row) => ({
    schema: row.schema,
    table: row.table,
    constraintName: row.constraint_name,
  }));
}
