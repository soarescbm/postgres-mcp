import { z } from 'zod';
import { defineTool, inputSchemaFromZod } from './registry.js';
import { query } from '../db/query.js';

const inputZod = z.object({
  include_system: z.boolean().optional().default(false),
});

type SchemaRow = { name: string; owner: string };

async function handler(args: unknown): Promise<SchemaRow[]> {
  const input = inputZod.parse(args);
  const result = await query<SchemaRow>(
    `SELECT n.nspname AS name,
            pg_catalog.pg_get_userbyid(n.nspowner) AS owner
       FROM pg_catalog.pg_namespace n
      WHERE ($1::bool
             OR (n.nspname NOT LIKE 'pg\\_%' ESCAPE '\\'
                 AND n.nspname <> 'information_schema'))
      ORDER BY n.nspname`,
    [input.include_system],
  );
  return result.rows;
}

export const tool = defineTool({
  name: 'list_schemas',
  description:
    'List Postgres schemas in the database. By default excludes system schemas (pg_*, information_schema).',
  inputSchema: inputSchemaFromZod(inputZod),
  handler,
});
