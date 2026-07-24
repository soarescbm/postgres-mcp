import { z } from 'zod';
import { defineTool, inputSchemaFromZod } from './registry.js';
import { query } from '../db/query.js';

const inputZod = z.object({
  schema: z.string().optional().default('public'),
  table: z.string().optional().nullable(),
});

type IndexOutput = {
  name: string;
  table: string;
  schema: string;
  columns: string[];
  unique: boolean;
  method: string;
};

async function handler(args: unknown): Promise<IndexOutput[]> {
  const input = inputZod.parse(args);
  // pg_get_indexdef(idx_oid, col_pos, pretty) retorna attname para colunas reais
  // e o texto da expressao (ex.: "lower(email)") para expression indexes.
  const result = await query<IndexOutput>(
    `SELECT ic.relname AS name,
            tc.relname AS "table",
            n.nspname AS schema,
            ARRAY(
              SELECT pg_catalog.pg_get_indexdef(i.indexrelid, k.ord::int, true)
                FROM unnest(i.indkey) WITH ORDINALITY AS k(attnum, ord)
               ORDER BY k.ord
            ) AS columns,
            i.indisunique AS "unique",
            am.amname AS method
       FROM pg_catalog.pg_index i
       JOIN pg_catalog.pg_class ic ON ic.oid = i.indexrelid
       JOIN pg_catalog.pg_class tc ON tc.oid = i.indrelid
       JOIN pg_catalog.pg_namespace n ON n.oid = tc.relnamespace
       JOIN pg_catalog.pg_am am ON am.oid = ic.relam
      WHERE n.nspname = $1
        AND ($2::text IS NULL OR tc.relname = $2)
      ORDER BY ic.relname`,
    [input.schema, input.table ?? null],
  );
  return result.rows;
}

export const tool = defineTool({
  name: 'list_indexes',
  description:
    'List indexes in a Postgres schema, optionally filtered by table. Columns are returned in index order.',
  inputSchema: inputSchemaFromZod(inputZod),
  handler,
});
