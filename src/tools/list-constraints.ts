import { z } from 'zod';
import { defineTool, inputSchemaFromZod } from './registry.js';
import { query } from '../db/query.js';
import {
  assertTableExists,
  formatConstraint,
  type Constraint,
  type ConstraintType,
} from '../db/catalog.js';

const inputZod = z.object({
  table: z.string(),
  schema: z.string().optional().default('public'),
});

const CONTYPE_MAP: Record<string, ConstraintType | undefined> = {
  p: 'PRIMARY KEY',
  u: 'UNIQUE',
  f: 'FOREIGN KEY',
  c: 'CHECK',
};

async function handler(args: unknown): Promise<Constraint[]> {
  const input = inputZod.parse(args);
  const { oid } = await assertTableExists(input.schema, input.table);
  const result = await query<{
    name: string;
    contype: string;
    columns: string[];
    definition: string | null;
  }>(
    `SELECT con.conname AS name,
            con.contype::text AS contype,
            ARRAY(
              SELECT a.attname::text
                FROM unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord)
                JOIN pg_catalog.pg_attribute a
                  ON a.attrelid = con.conrelid AND a.attnum = k.attnum
               ORDER BY k.ord
            ) AS columns,
            pg_catalog.pg_get_constraintdef(con.oid) AS definition
       FROM pg_catalog.pg_constraint con
      WHERE con.conrelid = $1::oid
      ORDER BY con.conname`,
    [oid],
  );

  return result.rows
    .filter((row) => CONTYPE_MAP[row.contype] !== undefined)
    .map((row) =>
      formatConstraint({
        name: row.name,
        type: CONTYPE_MAP[row.contype]!,
        columns: row.columns,
        definition: row.definition,
      }),
    );
}

export const tool = defineTool({
  name: 'list_constraints',
  description:
    'List constraints on a Postgres table: PRIMARY KEY, UNIQUE, FOREIGN KEY, CHECK. Throws TABLE_NOT_FOUND if the table does not exist.',
  inputSchema: inputSchemaFromZod(inputZod),
  handler,
});
