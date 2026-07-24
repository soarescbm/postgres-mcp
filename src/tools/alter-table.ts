import { z } from 'zod';
import { defineTool, inputSchemaFromZod } from './registry.js';
import { query } from '../db/query.js';
import { assertTableExists } from '../db/catalog.js';
import { buildAlterTable } from '../db/ddl-sql.js';
import { withDryRun } from '../db/dry-run.js';
import { listAffectedDependencies } from '../db/preview.js';
import type { DryRunResult } from '../db/dry-run.js';

const actionZod = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('add_column'),
      column: z.string().min(1),
      data_type: z.string().min(1),
      nullable: z.boolean().optional(),
      default: z.string().optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('drop_column'),
      column: z.string().min(1),
      cascade: z.boolean().default(false),
    })
    .strict(),
  z
    .object({
      type: z.literal('rename_column'),
      from: z.string().min(1),
      to: z.string().min(1),
    })
    .strict(),
  z
    .object({
      type: z.literal('set_default'),
      column: z.string().min(1),
      default: z.string().optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('set_nullable'),
      column: z.string().min(1),
      nullable: z.boolean(),
    })
    .strict(),
]);

const inputZod = z
  .object({
    table: z.string().min(1),
    schema: z.string().default('public'),
    action: actionZod,
    confirm: z.boolean().default(false),
  })
  .strict();

type Output = DryRunResult<Array<Record<string, unknown>>>;

async function handler(args: unknown): Promise<Output> {
  const input = inputZod.parse(args);
  await assertTableExists(input.schema, input.table);

  const built = buildAlterTable({
    table: input.table,
    schema: input.schema,
    action: input.action,
  });

  return await withDryRun<Array<Record<string, unknown>>>({
    confirm: input.confirm,
    build: () => ({ sql: built.sql, params: [] }),
    preview: async () => {
      const warnings: string[] = [];
      if (input.action.type === 'drop_column' && input.action.cascade) {
        const deps = await listAffectedDependencies(input.schema, input.table);
        deps.forEach((d) =>
          warnings.push(
            `FK from ${d.schema}.${d.table} via ${d.constraintName} (may be affected by CASCADE)`,
          ),
        );
      }
      return { estimatedRows: 0, warnings };
    },
    execute: async (sql) => {
      await query(sql, []);
      return { result: [], affectedRows: 0 };
    },
  });
}

export const tool = defineTool({
  name: 'alter_table',
  description:
    'Apply one DDL action to a Postgres table with mandatory dry-run. Supports 5 actions: add_column, drop_column (with optional cascade), rename_column, set_default (omit `default` to DROP DEFAULT), set_nullable. For drop_column with cascade=true, preview lists FKs that may be affected. Type strings validated by regex; default values are raw SQL (caller responsibility). Without `confirm: true`, returns preview with the SQL that would be executed. With `confirm: true`, executes the ALTER TABLE statement.',
  inputSchema: inputSchemaFromZod(inputZod),
  handler,
});
