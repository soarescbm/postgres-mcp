import { z } from 'zod';
import { defineTool, inputSchemaFromZod } from './registry.js';
import { query } from '../db/query.js';
import { buildCreateTable, type ColumnDef } from '../db/ddl-sql.js';
import { withDryRun } from '../db/dry-run.js';

const referenceZod = z
  .object({
    table: z.string(),
    column: z.string(),
    on_delete: z
      .enum(['CASCADE', 'SET NULL', 'SET DEFAULT', 'RESTRICT', 'NO ACTION'])
      .optional(),
    schema: z.string().optional(),
  })
  .strict();

const columnZod = z
  .object({
    name: z.string().min(1),
    type: z.string().min(1),
    nullable: z.boolean().optional(),
    default: z.string().optional(),
    primary_key: z.boolean().optional(),
    unique: z.boolean().optional(),
    references: referenceZod.optional(),
  })
  .strict();

const inputZod = z
  .object({
    name: z.string().min(1),
    schema: z.string().default('public'),
    columns: z.array(columnZod).min(1),
    if_not_exists: z.boolean().default(false),
    confirm: z.boolean().default(false),
  })
  .strict();

async function handler(args: unknown) {
  const input = inputZod.parse(args);

  // Sem assertTableExists — estamos criando a tabela
  const built = buildCreateTable({
    name: input.name,
    schema: input.schema,
    columns: input.columns as ColumnDef[],
    ifNotExists: input.if_not_exists,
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
  name: 'create_table',
  description:
    'Create a Postgres table with mandatory dry-run. Columns support type, NULL/NOT NULL, DEFAULT (raw SQL), PRIMARY KEY (inline or composite), UNIQUE, and FOREIGN KEY (with ON DELETE). Supports IF NOT EXISTS. Type strings are validated by defensive regex; default values are raw SQL (caller responsibility). Without confirm:true, returns preview with rendered DDL.',
  inputSchema: inputSchemaFromZod(inputZod),
  handler,
});
