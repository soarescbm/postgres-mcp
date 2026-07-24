import { z } from 'zod';
import { defineTool, inputSchemaFromZod } from './registry.js';
import { assertTableExists } from '../db/catalog.js';
import { buildDeleteSql } from '../db/dml-sql.js';
import { withDryRun } from '../db/dry-run.js';
import { estimateAffected, previewPlan, listAffectedDependencies } from '../db/preview.js';
import { query } from '../db/query.js';
import type { DryRunResult } from '../db/dry-run.js';

const inputZod = z
  .object({
    table: z.string().min(1),
    schema: z.string().default('public'),
    where: z
      .record(z.unknown())
      .refine((o) => Object.keys(o).length > 0, 'where must not be empty'),
    confirm: z.boolean().default(false),
  })
  .strict();

type RowRecord = Record<string, unknown>;

async function handler(args: unknown): Promise<DryRunResult<RowRecord[]>> {
  const input = inputZod.parse(args);
  await assertTableExists(input.schema, input.table);

  const built = buildDeleteSql(input.schema, input.table, input.where);

  return await withDryRun<RowRecord[]>({
    confirm: input.confirm,
    build: () => ({ sql: built.sql, params: built.params }),
    preview: async ({ sql, params }) => {
      const estimatedRows = await estimateAffected(
        input.schema,
        input.table,
        built.whereSql,
        built.whereParams,
      );
      const plan = await previewPlan(sql, params);
      const deps = await listAffectedDependencies(input.schema, input.table);
      const warnings = deps.map(
        (d) => `Other table references this: ${d.schema}.${d.table} via ${d.constraintName}`,
      );
      return { estimatedRows, plan, warnings };
    },
    execute: async (sql, params) => {
      const r = await query<RowRecord>(sql, params);
      return { result: r.rows, affectedRows: r.rowCount ?? 0 };
    },
  });
}

export const tool = defineTool({
  name: 'delete_rows',
  description:
    'Delete rows from a Postgres table matching `where`, with mandatory dry-run. ' +
    '`where` is required and must not be empty (protection against mass deletes). ' +
    '`where` accepts equality matching with `null` meaning `IS NULL`. ' +
    'Preview includes warnings for other tables with FKs pointing to this table ' +
    '(CASCADE/RESTRICT/SET NULL behavior not detailed — use `describe_table` for FK actions). ' +
    'Without `confirm: true`, returns preview only. With `confirm: true`, executes DELETE.',
  inputSchema: inputSchemaFromZod(inputZod),
  handler,
});
