import { z } from 'zod';
import { defineTool, inputSchemaFromZod } from './registry.js';
import { query } from '../db/query.js';
import { assertTableExists } from '../db/catalog.js';
import { buildUpdateSql } from '../db/dml-sql.js';
import { withDryRun } from '../db/dry-run.js';
import { previewPlan, estimateAffected } from '../db/preview.js';
import type { DryRunResult } from '../db/dry-run.js';

const inputZod = z
  .object({
    table: z.string().min(1),
    schema: z.string().default('public'),
    set: z
      .record(z.unknown())
      .refine((o) => Object.keys(o).length > 0, 'set must not be empty'),
    where: z
      .record(z.unknown())
      .refine((o) => Object.keys(o).length > 0, 'where must not be empty'),
    confirm: z.boolean().default(false),
  })
  .strict();

type Output = DryRunResult<Array<Record<string, unknown>>>;

async function handler(args: unknown): Promise<Output> {
  const input = inputZod.parse(args);
  await assertTableExists(input.schema, input.table);

  // buildUpdateSql expoe whereSql/whereParams ja standalone ($1..$M) — usar direto em estimateAffected.
  const built = buildUpdateSql(
    input.schema,
    input.table,
    input.set as Record<string, unknown>,
    input.where as Record<string, unknown>,
  );

  const result = await withDryRun<Array<Record<string, unknown>>>({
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
      // Sem FK warnings em v1 (D54)
      return { estimatedRows, plan, warnings: [] };
    },
    execute: async (sql, params) => {
      const r = await query<Record<string, unknown>>(sql, params);
      return { result: r.rows, affectedRows: r.rowCount ?? 0 };
    },
  });

  return result;
}

export const tool = defineTool({
  name: 'update_rows',
  description:
    'Update rows in a Postgres table matching `where`, with mandatory dry-run. Both `set` and `where` are required and must not be empty (protection against mass updates). `where` accepts equality matching with `null` meaning `IS NULL`. Without `confirm: true`, returns preview with `estimatedRows` and EXPLAIN plan. With `confirm: true`, executes UPDATE and returns affected rows.',
  inputSchema: inputSchemaFromZod(inputZod),
  handler,
});
