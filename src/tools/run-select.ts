import { z } from 'zod';
import { McpError, ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { defineTool, inputSchemaFromZod } from './registry.js';
import { query } from '../db/query.js';
import { isReadOnlyQuery } from '../db/sql-validator.js';
import { resolveTypeName } from '../db/types-map.js';

const inputZod = z.object({
  sql: z.string().min(1),
  params: z.array(z.unknown()).optional().default([]),
  explain: z.boolean().optional().default(false),
});

type Output = {
  columns: Array<{ name: string; type: string }>;
  rows: Array<Record<string, unknown>>;
  rowCount: number;
  durationMs: number;
};

async function handler(args: unknown): Promise<Output> {
  const input = inputZod.parse(args);
  const validation = await isReadOnlyQuery(input.sql);
  if (!validation.ok) {
    throw new McpError(ErrorCode.InvalidParams, validation.reason, { code: 'INVALID_QUERY' });
  }

  const sql = input.explain ? `EXPLAIN (FORMAT JSON) ${input.sql}` : input.sql;
  const start = Date.now();
  const result = await query<Record<string, unknown>>(sql, input.params);
  const durationMs = Date.now() - start;

  return {
    columns: result.fields.map((f) => ({
      name: f.name,
      type: resolveTypeName(f.dataTypeID),
    })),
    rows: result.rows,
    rowCount: result.rowCount,
    durationMs,
  };
}

export const tool = defineTool({
  name: 'run_select',
  description:
    'Execute a read-only SQL query (SELECT or EXPLAIN). Multi-statement and non-SELECT queries are rejected via AST validation (libpg-query). v1 has no row limit — use LIMIT in your SQL to control response size.',
  inputSchema: inputSchemaFromZod(inputZod),
  handler,
});
