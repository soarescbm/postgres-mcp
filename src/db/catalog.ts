import { McpError, ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { query } from './query.js';

export type Column = {
  name: string;
  type: string;
  nullable: boolean;
  default: string | null;
  position: number;
};

export type ConstraintType = 'PRIMARY KEY' | 'UNIQUE' | 'FOREIGN KEY' | 'CHECK';

export type Constraint = {
  name: string;
  type: ConstraintType;
  columns: string[];
  definition?: string;
};

export type Index = {
  name: string;
  columns: string[];
  unique: boolean;
  method: string;
};

type ColumnRow = {
  name: string;
  type: string;
  nullable: boolean;
  default: string | null;
  position: number | string;
};

type ConstraintRow = {
  name: string;
  type: ConstraintType;
  columns: string[];
  definition?: string | null;
};

type IndexRow = {
  name: string;
  columns: string[];
  unique: boolean;
  method: string;
};

export function formatColumn(row: ColumnRow): Column {
  return {
    name: row.name,
    type: row.type,
    nullable: row.nullable,
    default: row.default,
    position: typeof row.position === 'string' ? Number(row.position) : row.position,
  };
}

export function formatConstraint(row: ConstraintRow): Constraint {
  const out: Constraint = {
    name: row.name,
    type: row.type,
    columns: row.columns,
  };
  if (row.definition !== undefined && row.definition !== null) {
    out.definition = row.definition;
  }
  return out;
}

export function formatIndex(row: IndexRow): Index {
  return {
    name: row.name,
    columns: row.columns,
    unique: row.unique,
    method: row.method,
  };
}

export async function assertTableExists(
  schema: string,
  table: string,
): Promise<{ oid: number }> {
  const result = await query<{ oid: number }>(
    `SELECT c.oid::int AS oid
       FROM pg_catalog.pg_class c
       JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = $1
        AND c.relname = $2
        AND c.relkind IN ('r','p')`,
    [schema, table],
  );
  if (result.rows.length === 0) {
    throw new McpError(
      ErrorCode.InvalidParams,
      `Tabela nao encontrada: ${schema}.${table}`,
      { code: 'TABLE_NOT_FOUND' },
    );
  }
  const row = result.rows[0]!;
  return { oid: row.oid };
}

export type DependentView = {
  schema: string;
  name: string;
  kind: 'view' | 'materialized_view';
};

/**
 * Retorna as views e materialized views que dependem diretamente da tabela
 * identificada pelo seu OID.
 *
 * Usa pg_depend + pg_rewrite + pg_class para identificar entidades com
 * regras de rewrite vinculadas ao objeto referenciado.
 * DISTINCT evita duplicacao (uma view pode ter multiplas rewrite rules).
 */
export async function findDependentViews(oid: number): Promise<DependentView[]> {
  const result = await query<{ schema: string; name: string; kind: 'view' | 'materialized_view' }>(
    `SELECT DISTINCT
            n.nspname::text AS schema,
            c.relname::text AS name,
            CASE c.relkind WHEN 'v' THEN 'view' ELSE 'materialized_view' END AS kind
       FROM pg_catalog.pg_depend d
       JOIN pg_catalog.pg_rewrite r ON r.oid = d.objid
       JOIN pg_catalog.pg_class c ON c.oid = r.ev_class
       JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE d.refobjid = $1::oid
        AND d.deptype = 'n'
        AND c.relkind IN ('v', 'm')
        AND c.oid <> $1::oid
      ORDER BY schema, name`,
    [oid],
  );
  return result.rows;
}

export type IndexDetails = {
  indrelid: number;
  indisprimary: boolean;
  indisunique: boolean;
};

/**
 * Retorna detalhes de um indice pelo schema e nome, ou null se nao encontrado.
 *
 * Usado por drop_index para verificar se o indice e PK ou UNIQUE constraint
 * e emitir warning preventivo antes da execucao.
 */
export async function findIndexDetails(
  schema: string,
  name: string,
): Promise<IndexDetails | null> {
  const result = await query<{ indrelid: number; indisprimary: boolean; indisunique: boolean }>(
    `SELECT i.indrelid::int AS indrelid,
            i.indisprimary AS indisprimary,
            i.indisunique AS indisunique
       FROM pg_catalog.pg_index i
       JOIN pg_catalog.pg_class c ON c.oid = i.indexrelid
       JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = $1 AND c.relname = $2
      LIMIT 1`,
    [schema, name],
  );
  if (result.rows.length === 0) {
    return null;
  }
  return result.rows[0]!;
}

export type RequiredColumn = {
  name: string;
  hasDefault: boolean;
};

/**
 * Retorna as colunas NOT NULL de uma tabela identificada pelo seu OID.
 * Para cada coluna, indica se possui valor default (via pg_attrdef).
 *
 * Usado por insert_row em preview para emitir warnings de colunas obrigatorias ausentes.
 */
export async function findRequiredColumns(oid: number): Promise<RequiredColumn[]> {
  const result = await query<{ name: string; has_default: boolean }>(
    `SELECT a.attname::text AS name,
            (d.adbin IS NOT NULL) AS has_default
       FROM pg_catalog.pg_attribute a
       LEFT JOIN pg_catalog.pg_attrdef d
         ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE a.attrelid = $1::oid
        AND a.attnum > 0
        AND NOT a.attisdropped
        AND a.attnotnull = true
      ORDER BY a.attnum`,
    [oid],
  );
  return result.rows.map((row) => ({
    name: row.name,
    hasDefault: row.has_default,
  }));
}
