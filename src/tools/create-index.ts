import { z } from 'zod';
import { defineTool, inputSchemaFromZod } from './registry.js';
import { query } from '../db/query.js';
import { buildCreateIndex } from '../db/ddl-sql.js';
import { withDryRun } from '../db/dry-run.js';
import { assertTableExists } from '../db/catalog.js';

const inputZod = z
  .object({
    table: z.string().min(1),
    schema: z.string().default('public'),
    columns: z.array(z.string().min(1)).min(1),
    unique: z.boolean().default(false),
    name: z.string().min(1).optional(),
    method: z.enum(['btree']).default('btree'),
    confirm: z.boolean().default(false),
  })
  .strict();

async function handler(args: unknown) {
  const input = inputZod.parse(args);

  await assertTableExists(input.schema, input.table);

  const built = buildCreateIndex({
    table: input.table,
    schema: input.schema,
    columns: input.columns,
    unique: input.unique,
    name: input.name,
    method: input.method,
  });

  return withDryRun({
    confirm: input.confirm,
    build: () => ({ sql: built.sql, params: [] as ReadonlyArray<unknown> }),
    preview: async () => {
      // EXPLAIN nao funciona em DDL — retornar so estimatedRows: 0
      return { estimatedRows: 0, warnings: [] };
    },
    execute: async (sql) => {
      await query(sql, []);
      return { result: [], affectedRows: 0 };
    },
  });
}

export const tool = defineTool({
  name: 'create_index',
  description:
    'Create an index on a Postgres table with mandatory dry-run. Auto-generates a name `idx_<table>_<col1>_<col2>...` (sanitized + truncated to 63 chars) if `name` is omitted. v1 supports btree only; gin/gist in v1.x. Supports UNIQUE indexes and composite columns (preserves order). Without confirm:true, returns preview with rendered DDL.',
  inputSchema: inputSchemaFromZod(inputZod),
  handler,
});
