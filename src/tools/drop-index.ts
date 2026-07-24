import { z } from 'zod';
import { McpError, ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { defineTool, inputSchemaFromZod } from './registry.js';
import { findIndexDetails } from '../db/catalog.js';
import { buildDropIndex } from '../db/ddl-sql.js';
import { withDryRun } from '../db/dry-run.js';
import { query } from '../db/query.js';
import type { DryRunResult } from '../db/dry-run.js';

const inputZod = z
  .object({
    name: z.string().min(1),
    schema: z.string().default('public'),
    if_exists: z.boolean().default(false),
    confirm: z.boolean().default(false),
  })
  .strict();

type RowRecord = Record<string, unknown>;

async function handler(args: unknown): Promise<DryRunResult<RowRecord[]>> {
  const input = inputZod.parse(args);

  const details = await findIndexDetails(input.schema, input.name);

  if (details === null && !input.if_exists) {
    throw new McpError(
      ErrorCode.InvalidParams,
      `Indice nao encontrado: ${input.schema}.${input.name}`,
      { code: 'INDEX_NOT_FOUND' },
    );
  }

  const built = buildDropIndex({
    name: input.name,
    schema: input.schema,
    ifExists: input.if_exists,
  });

  return await withDryRun<RowRecord[]>({
    confirm: input.confirm,
    build: () => ({ sql: built.sql, params: [] }),
    preview: async () => {
      const warnings: string[] = [];
      if (details !== null) {
        if (details.indisprimary) {
          warnings.push(
            'Dropping a PRIMARY KEY index — Postgres will reject; drop the constraint instead via alter_table',
          );
        } else if (details.indisunique) {
          warnings.push(
            'This is a UNIQUE constraint index — dropping it may break referential integrity',
          );
        }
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
  name: 'drop_index',
  description:
    'Drop a Postgres index by name with mandatory dry-run. ' +
    'Preview detects PRIMARY KEY and UNIQUE constraint indexes and emits warnings ' +
    '(Postgres rejects dropping PK indexes directly — use alter_table to drop the constraint). ' +
    'Supports IF EXISTS (no-op if index missing). ' +
    'Schema defaults to \'public\'. ' +
    'Without `confirm: true`, returns preview only (index is NOT removed). ' +
    'With `confirm: true`, executes DROP INDEX.',
  inputSchema: inputSchemaFromZod(inputZod),
  handler,
});
