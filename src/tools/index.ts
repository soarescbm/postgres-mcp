import type { ToolDef } from '../types.js';
import { tool as alterTable } from './alter-table.js';
import { tool as createIndex } from './create-index.js';
import { tool as createTable } from './create-table.js';
import { tool as deleteRows } from './delete-rows.js';
import { tool as describeTable } from './describe-table.js';
import { tool as dropIndex } from './drop-index.js';
import { tool as dropTable } from './drop-table.js';
import { tool as insertRow } from './insert-row.js';
import { tool as listConstraints } from './list-constraints.js';
import { tool as listIndexes } from './list-indexes.js';
import { tool as listSchemas } from './list-schemas.js';
import { tool as listTables } from './list-tables.js';
import { tool as runSelect } from './run-select.js';
import { tool as updateRows } from './update-rows.js';

// Alphabetical order for stable tools/list output
export const tools: ToolDef[] = [
  alterTable,
  createIndex,
  createTable,
  deleteRows,
  describeTable,
  dropIndex,
  dropTable,
  insertRow,
  listConstraints,
  listIndexes,
  listSchemas,
  listTables,
  runSelect,
  updateRows,
];
