import { z } from 'zod';
import { defineTool, inputSchemaFromZod } from './registry.js';
import { query } from '../db/query.js';
import {
  assertTableExists,
  formatColumn,
  formatConstraint,
  formatIndex,
  type Column,
  type Constraint,
  type Index,
} from '../db/catalog.js';

const inputZod = z.object({
  table: z.string(),
  schema: z.string().optional().default('public'),
});

type OnAction = 'CASCADE' | 'SET NULL' | 'SET DEFAULT' | 'RESTRICT' | 'NO ACTION';

type ForeignKey = {
  name: string;
  columns: string[];
  references: { schema: string; table: string; columns: string[] };
  onDelete: OnAction;
  onUpdate: OnAction;
};

type DescribeOutput = {
  schema: string;
  name: string;
  columns: Column[];
  primaryKey: string[];
  foreignKeys: ForeignKey[];
  constraints: Constraint[];
  indexes: Index[];
};

const FK_ACTION_MAP: Record<string, OnAction> = {
  a: 'NO ACTION',
  r: 'RESTRICT',
  c: 'CASCADE',
  n: 'SET NULL',
  d: 'SET DEFAULT',
};

async function queryColumns(oid: number): Promise<Column[]> {
  const result = await query<{
    name: string;
    type: string;
    nullable: boolean;
    default: string | null;
    position: number;
  }>(
    `SELECT a.attname AS name,
            pg_catalog.format_type(a.atttypid, a.atttypmod) AS type,
            NOT a.attnotnull AS nullable,
            pg_catalog.pg_get_expr(d.adbin, d.adrelid) AS default,
            a.attnum::int AS position
       FROM pg_catalog.pg_attribute a
       LEFT JOIN pg_catalog.pg_attrdef d
         ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE a.attrelid = $1::oid
        AND a.attnum > 0
        AND NOT a.attisdropped
      ORDER BY a.attnum`,
    [oid],
  );
  return result.rows.map(formatColumn);
}

async function queryPrimaryKey(oid: number): Promise<string[]> {
  const result = await query<{ columns: string[] }>(
    `SELECT ARRAY(
              SELECT a.attname::text
                FROM unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord)
                JOIN pg_catalog.pg_attribute a
                  ON a.attrelid = con.conrelid AND a.attnum = k.attnum
               ORDER BY k.ord
            ) AS columns
       FROM pg_catalog.pg_constraint con
      WHERE con.conrelid = $1::oid
        AND con.contype = 'p'
      LIMIT 1`,
    [oid],
  );
  if (result.rows.length === 0) return [];
  return result.rows[0]!.columns;
}

async function queryForeignKeys(oid: number): Promise<ForeignKey[]> {
  const result = await query<{
    name: string;
    columns: string[];
    ref_schema: string;
    ref_table: string;
    ref_columns: string[];
    on_delete: string;
    on_update: string;
  }>(
    `SELECT con.conname AS name,
            ARRAY(
              SELECT a.attname::text
                FROM unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord)
                JOIN pg_catalog.pg_attribute a
                  ON a.attrelid = con.conrelid AND a.attnum = k.attnum
               ORDER BY k.ord
            ) AS columns,
            fn.nspname AS ref_schema,
            fc.relname AS ref_table,
            ARRAY(
              SELECT a.attname::text
                FROM unnest(con.confkey) WITH ORDINALITY AS k(attnum, ord)
                JOIN pg_catalog.pg_attribute a
                  ON a.attrelid = con.confrelid AND a.attnum = k.attnum
               ORDER BY k.ord
            ) AS ref_columns,
            con.confdeltype::text AS on_delete,
            con.confupdtype::text AS on_update
       FROM pg_catalog.pg_constraint con
       JOIN pg_catalog.pg_class fc ON fc.oid = con.confrelid
       JOIN pg_catalog.pg_namespace fn ON fn.oid = fc.relnamespace
      WHERE con.conrelid = $1::oid
        AND con.contype = 'f'
      ORDER BY con.conname`,
    [oid],
  );
  return result.rows.map((row) => ({
    name: row.name,
    columns: row.columns,
    references: {
      schema: row.ref_schema,
      table: row.ref_table,
      columns: row.ref_columns,
    },
    onDelete: FK_ACTION_MAP[row.on_delete] ?? 'NO ACTION',
    onUpdate: FK_ACTION_MAP[row.on_update] ?? 'NO ACTION',
  }));
}

async function queryOtherConstraints(oid: number): Promise<Constraint[]> {
  // UNIQUE expoe colunas via con.conkey; CHECK fica [] (a definicao basta para a expressao).
  const result = await query<{
    name: string;
    contype: string;
    definition: string;
    columns: string[];
  }>(
    `SELECT con.conname AS name,
            con.contype::text AS contype,
            pg_catalog.pg_get_constraintdef(con.oid) AS definition,
            CASE WHEN con.contype = 'u' THEN
              ARRAY(
                SELECT a.attname::text
                  FROM unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord)
                  JOIN pg_catalog.pg_attribute a
                    ON a.attrelid = con.conrelid AND a.attnum = k.attnum
                 ORDER BY k.ord
              )
            ELSE ARRAY[]::text[]
            END AS columns
       FROM pg_catalog.pg_constraint con
      WHERE con.conrelid = $1::oid
        AND con.contype IN ('u', 'c')
      ORDER BY con.conname`,
    [oid],
  );
  return result.rows.map((row) =>
    formatConstraint({
      name: row.name,
      type: row.contype === 'u' ? 'UNIQUE' : 'CHECK',
      columns: row.columns,
      definition: row.definition,
    }),
  );
}

async function queryIndexes(oid: number): Promise<Index[]> {
  const result = await query<{
    name: string;
    columns: string[];
    unique: boolean;
    method: string;
  }>(
    // pg_get_indexdef preserva expression columns (lower(x)) que JOIN com pg_attribute descartaria.
    `SELECT ic.relname AS name,
            ARRAY(
              SELECT pg_catalog.pg_get_indexdef(i.indexrelid, k.ord::int, true)
                FROM unnest(i.indkey) WITH ORDINALITY AS k(attnum, ord)
               ORDER BY k.ord
            ) AS columns,
            i.indisunique AS "unique",
            am.amname AS method
       FROM pg_catalog.pg_index i
       JOIN pg_catalog.pg_class ic ON ic.oid = i.indexrelid
       JOIN pg_catalog.pg_am am ON am.oid = ic.relam
      WHERE i.indrelid = $1::oid
      ORDER BY ic.relname`,
    [oid],
  );
  return result.rows.map(formatIndex);
}

async function handler(args: unknown): Promise<DescribeOutput> {
  const input = inputZod.parse(args);
  const { oid } = await assertTableExists(input.schema, input.table);

  const [columns, primaryKey, foreignKeys, constraints, indexes] = await Promise.all([
    queryColumns(oid),
    queryPrimaryKey(oid),
    queryForeignKeys(oid),
    queryOtherConstraints(oid),
    queryIndexes(oid),
  ]);

  return {
    schema: input.schema,
    name: input.table,
    columns,
    primaryKey,
    foreignKeys,
    constraints,
    indexes,
  };
}

export const tool = defineTool({
  name: 'describe_table',
  description:
    'Describe a Postgres table: columns (name, type, nullable, default), primary key, foreign keys (with ON DELETE/UPDATE actions), constraints (UNIQUE, CHECK), and indexes. Throws TABLE_NOT_FOUND if the table does not exist.',
  inputSchema: inputSchemaFromZod(inputZod),
  handler,
});
