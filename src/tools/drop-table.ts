import { z } from 'zod';
import { defineTool, inputSchemaFromZod } from './registry.js';
import { assertTableExists, findDependentViews } from '../db/catalog.js';
import { buildDropTable } from '../db/ddl-sql.js';
import { withDryRun } from '../db/dry-run.js';
import { listAffectedDependencies } from '../db/preview.js';
import { query } from '../db/query.js';
import type { DryRunResult } from '../db/dry-run.js';

const inputZod = z
  .object({
    table: z.string().min(1),
    schema: z.string().default('public'),
    cascade: z.boolean().default(false),
    if_exists: z.boolean().default(false),
    confirm: z.boolean().default(false),
  })
  .strict();

type RowRecord = Record<string, unknown>;

/**
 * Tenta obter o OID da tabela pelo schema e nome.
 * Retorna null se a tabela nao existir (nao lanca erro).
 */
async function tryGetTableOid(schema: string, name: string): Promise<number | null> {
  const r = await query<{ oid: number }>(
    `SELECT c.oid::int AS oid
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = $1
        AND c.relname = $2
        AND c.relkind = 'r'
      LIMIT 1`,
    [schema, name],
  );
  return r.rows[0]?.oid ?? null;
}

async function handler(args: unknown): Promise<DryRunResult<RowRecord[]>> {
  const input = inputZod.parse(args);

  const tableOid = await tryGetTableOid(input.schema, input.table);

  if (tableOid === null && !input.if_exists) {
    // assertTableExists lanca TABLE_NOT_FOUND com McpError
    await assertTableExists(input.schema, input.table);
  }

  const built = buildDropTable({
    table: input.table,
    schema: input.schema,
    cascade: input.cascade,
    ifExists: input.if_exists,
  });

  return await withDryRun<RowRecord[]>({
    confirm: input.confirm,
    build: () => ({ sql: built.sql, params: [] }),
    preview: async () => {
      const warnings: string[] = [];

      if (tableOid !== null) {
        const [fkDeps, viewDeps] = await Promise.all([
          listAffectedDependencies(input.schema, input.table),
          findDependentViews(tableOid),
        ]);

        fkDeps.forEach((d) =>
          warnings.push(`FK from ${d.schema}.${d.table} via ${d.constraintName}`),
        );

        viewDeps.forEach((v) =>
          warnings.push(
            `${v.kind === 'view' ? 'View' : 'Materialized view'} ${v.schema}.${v.name} depends on this table`,
          ),
        );

        if (fkDeps.length + viewDeps.length > 0 && !input.cascade) {
          warnings.push('DROP will fail without cascade=true due to existing dependencies');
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
  name: 'drop_table',
  description:
    'Drop a Postgres table with mandatory dry-run. ' +
    'Preview lists FK constraints from other tables AND views/materialized views that depend on this table. ' +
    'If dependencies exist and cascade=false, an explicit warning is added: the DROP will fail at execute time. ' +
    'Supports IF EXISTS (no-op if table is missing, no error). ' +
    'cascade=true forces CASCADE, removing dependent objects (FKs, views) automatically. ' +
    'Without `confirm: true`, returns preview only. With `confirm: true`, executes DROP TABLE.',
  inputSchema: inputSchemaFromZod(inputZod),
  handler,
});
