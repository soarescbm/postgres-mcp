import { z } from 'zod';
import { defineTool, inputSchemaFromZod } from './registry.js';
import { query } from '../db/query.js';
import { assertTableExists, findRequiredColumns } from '../db/catalog.js';
import { buildInsertSql } from '../db/dml-sql.js';
import { withDryRun } from '../db/dry-run.js';
import { previewPlan } from '../db/preview.js';

const inputZod = z
  .object({
    table: z.string().min(1),
    schema: z.string().default('public'),
    values: z.record(z.unknown()),
    returning: z.array(z.string()).default(['*']),
    confirm: z.boolean().default(false),
  })
  .strict();

type InsertResult = Array<Record<string, unknown>>;

async function handler(args: unknown) {
  const input = inputZod.parse(args);

  const { oid } = await assertTableExists(input.schema, input.table);
  const required = await findRequiredColumns(oid);

  const providedKeys = new Set(Object.keys(input.values));
  const warnings: string[] = required
    .filter((col) => !col.hasDefault && !providedKeys.has(col.name))
    .map(
      (col) =>
        `Column '${col.name}' is NOT NULL and has no default — INSERT will fail`,
    );

  return withDryRun<InsertResult>({
    confirm: input.confirm,
    build: () => buildInsertSql(input.schema, input.table, input.values, input.returning),
    preview: async ({ sql, params }) => ({
      estimatedRows: 1,
      plan: await previewPlan(sql, params),
      warnings,
    }),
    execute: async (sql, params) => {
      const r = await query<Record<string, unknown>>(sql, params);
      return { result: r.rows, affectedRows: r.rowCount ?? 0 };
    },
  });
}

export const tool = defineTool({
  name: 'insert_row',
  description:
    'Insert one row into a Postgres table with mandatory dry-run. Without `confirm: true`, returns a preview with the rendered SQL, EXPLAIN plan, and warnings for NOT NULL columns that are missing. With `confirm: true`, executes the INSERT and returns affected rows + RETURNING result. Empty `values` produces `DEFAULT VALUES`. Default `returning: [\'*\']`.',
  inputSchema: inputSchemaFromZod(inputZod),
  handler,
});
