import { z } from 'zod';
import { defineTool, inputSchemaFromZod } from './registry.js';
import { query } from '../db/query.js';

const inputZod = z.object({
  schema: z.string().optional().default('public'),
  include_views: z.boolean().optional().default(false),
});

type RelKind = 'table' | 'view' | 'materialized_view';

type TableRow = {
  name: string;
  schema: string;
  type: RelKind;
  rowEstimate: number;
};

async function handler(args: unknown): Promise<TableRow[]> {
  const input = inputZod.parse(args);
  const kinds = input.include_views ? ['r', 'p', 'v', 'm'] : ['r', 'p'];
  const result = await query<{
    name: string;
    schema: string;
    type: RelKind;
    row_estimate: string | number;
  }>(
    `SELECT c.relname AS name,
            n.nspname AS schema,
            CASE c.relkind
              WHEN 'r' THEN 'table'
              WHEN 'p' THEN 'table'
              WHEN 'v' THEN 'view'
              WHEN 'm' THEN 'materialized_view'
            END AS type,
            GREATEST(c.reltuples, 0)::bigint AS row_estimate
       FROM pg_catalog.pg_class c
       JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = $1
        AND c.relkind::text = ANY($2::text[])
      ORDER BY c.relname`,
    [input.schema, kinds],
  );
  return result.rows.map((row) => ({
    name: row.name,
    schema: row.schema,
    type: row.type,
    rowEstimate: Number(row.row_estimate),
  }));
}

export const tool = defineTool({
  name: 'list_tables',
  description:
    'List tables (and optionally views) in a Postgres schema. Returns row count estimates from pg_class.reltuples (may be 0 for never-analyzed tables).',
  inputSchema: inputSchemaFromZod(inputZod),
  handler,
});
