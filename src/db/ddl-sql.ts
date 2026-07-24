/**
 * Builders de SQL para operacoes DDL (CREATE/ALTER/DROP TABLE/INDEX).
 *
 * Invariantes de seguranca:
 * - Identificadores (schema, table, column, index) sempre escapados via `escapeIdent`/`escapeQualifiedRef`
 * - Tipos de colunas validados por regex defensiva antes de interpolar (`validateColumnType`)
 * - `on_delete` validado por whitelist (`validateOnDelete`)
 * - Valores `default` sao RAW — NAO sanitizados. Devem ser literais SQL validos fornecidos
 *   pelo caller (ex.: `'static_text'`, `42`, `now()`, `CURRENT_TIMESTAMP`). Nunca interpolar
 *   input de usuario final sem validacao no caller. (D61)
 * - DDL nao usa placeholders `$N` — SQL retornado em `params: []`
 */

import { escapeIdent, escapeQualifiedRef } from './identifier.js';

export type BuiltSql = {
  sql: string;
  params: ReadonlyArray<unknown>;
};

export type ColumnDef = {
  name: string;
  type: string;
  nullable?: boolean;
  default?: string;
  primary_key?: boolean;
  unique?: boolean;
  references?: {
    table: string;
    column: string;
    on_delete?: string;
    schema?: string;
  };
};

export type AlterAction =
  | { type: 'add_column'; column: string; data_type: string; nullable?: boolean; default?: string }
  | { type: 'drop_column'; column: string; cascade?: boolean }
  | { type: 'rename_column'; from: string; to: string }
  | { type: 'set_default'; column: string; default?: string }
  | { type: 'set_nullable'; column: string; nullable: boolean };

/**
 * Valida um tipo de coluna SQL via regex defensiva.
 * Aceita: `text`, `varchar(255)`, `numeric(10,2)`, `timestamp with time zone`, `text[]`, `my_enum`.
 * Rejeita: `;`, `--`, `'`, `"`, brackets aninhados, qualquer char fora do conjunto permitido.
 *
 * Nao suporta em v1: custom types em quotes (`"My Type"`), multi-dim arrays (`text[][]`).
 *
 * @throws {Error} se o tipo nao corresponder ao padrao permitido
 */
export function validateColumnType(type: string): void {
  const valid = /^[a-zA-Z][a-zA-Z0-9_ ]*(\( *\d+( *, *\d+)? *\))?( *\[\])?$/.test(type);
  if (!valid) {
    throw new Error(`Invalid column type: ${type}`);
  }
}

const VALID_ON_DELETE = new Set(['CASCADE', 'SET NULL', 'SET DEFAULT', 'RESTRICT', 'NO ACTION']);

/**
 * Valida a acao ON DELETE de uma FK.
 * Aceita: `CASCADE`, `SET NULL`, `SET DEFAULT`, `RESTRICT`, `NO ACTION`.
 *
 * @throws {Error} se a acao nao estiver na whitelist
 * @returns a propria string (para uso como expressao)
 */
export function validateOnDelete(action: string): string {
  if (!VALID_ON_DELETE.has(action)) {
    throw new Error(`Invalid ON DELETE action: ${action}`);
  }
  return action;
}

/**
 * Monta SQL de CREATE TABLE com colunas inline, constraints PK/UNIQUE/FK.
 *
 * - PK inline somente quando exatamente 1 coluna tem `primary_key: true`.
 * - Multiplas PKs geram clausula `PRIMARY KEY (col1, col2, ...)` ao final.
 * - Tipo de cada coluna e validado por `validateColumnType`.
 * - `default` e raw — ver JSDoc do modulo.
 */
export function buildCreateTable(input: {
  name: string;
  schema: string;
  columns: ColumnDef[];
  ifNotExists: boolean;
}): BuiltSql {
  const { name, schema, columns, ifNotExists } = input;
  const ref = escapeQualifiedRef(schema, name);
  const ifNotExistsClause = ifNotExists ? 'IF NOT EXISTS ' : '';

  const pkColumns = columns.filter((c) => c.primary_key);
  const inlinePk = pkColumns.length === 1;

  const colDefs = columns.map((col) => {
    validateColumnType(col.type);
    const colName = escapeIdent(col.name);
    let def = `${colName} ${col.type}`;

    // NULL/NOT NULL — default do Postgres e nullable, entao so emitir NOT NULL quando necessario
    if (col.nullable === false) {
      def += ' NOT NULL';
    }

    if (col.default !== undefined) {
      def += ` DEFAULT ${col.default}`;
    }

    if (inlinePk && col.primary_key) {
      def += ' PRIMARY KEY';
    }

    if (col.unique && !(inlinePk && col.primary_key)) {
      def += ' UNIQUE';
    }

    if (col.references) {
      const refSchema = col.references.schema ?? 'public';
      const refTable = escapeQualifiedRef(refSchema, col.references.table);
      const refCol = escapeIdent(col.references.column);
      def += ` REFERENCES ${refTable}(${refCol})`;
      if (col.references.on_delete !== undefined) {
        def += ` ON DELETE ${validateOnDelete(col.references.on_delete)}`;
      }
    }

    return def;
  });

  // Clausula composite PK quando >1 coluna ou quando inlinePk e false mas ha PKs
  if (!inlinePk && pkColumns.length > 0) {
    const pkCols = pkColumns.map((c) => escapeIdent(c.name)).join(', ');
    colDefs.push(`PRIMARY KEY (${pkCols})`);
  }

  const sql = `CREATE TABLE ${ifNotExistsClause}${ref} (${colDefs.join(', ')})`;
  return { sql, params: [] };
}

/**
 * Monta SQL de ALTER TABLE para uma das 5 acoes suportadas.
 *
 * Acoes: `add_column`, `drop_column`, `rename_column`, `set_default`, `set_nullable`.
 */
export function buildAlterTable(input: {
  table: string;
  schema: string;
  action: AlterAction;
}): BuiltSql {
  const { table, schema, action } = input;
  const ref = escapeQualifiedRef(schema, table);

  let actionSql: string;

  switch (action.type) {
    case 'add_column': {
      validateColumnType(action.data_type);
      const col = escapeIdent(action.column);
      let def = `${col} ${action.data_type}`;
      if (action.nullable === false) {
        def += ' NOT NULL';
      }
      if (action.default !== undefined) {
        def += ` DEFAULT ${action.default}`;
      }
      actionSql = `ADD COLUMN ${def}`;
      break;
    }
    case 'drop_column': {
      const col = escapeIdent(action.column);
      actionSql = `DROP COLUMN ${col}${action.cascade ? ' CASCADE' : ''}`;
      break;
    }
    case 'rename_column': {
      const from = escapeIdent(action.from);
      const to = escapeIdent(action.to);
      actionSql = `RENAME COLUMN ${from} TO ${to}`;
      break;
    }
    case 'set_default': {
      const col = escapeIdent(action.column);
      if (action.default === undefined) {
        actionSql = `ALTER COLUMN ${col} DROP DEFAULT`;
      } else {
        actionSql = `ALTER COLUMN ${col} SET DEFAULT ${action.default}`;
      }
      break;
    }
    case 'set_nullable': {
      const col = escapeIdent(action.column);
      actionSql = action.nullable
        ? `ALTER COLUMN ${col} DROP NOT NULL`
        : `ALTER COLUMN ${col} SET NOT NULL`;
      break;
    }
  }

  const sql = `ALTER TABLE ${ref} ${actionSql}`;
  return { sql, params: [] };
}

/**
 * Monta SQL de DROP TABLE.
 */
export function buildDropTable(input: {
  table: string;
  schema: string;
  cascade: boolean;
  ifExists: boolean;
}): BuiltSql {
  const { table, schema, cascade, ifExists } = input;
  const ref = escapeQualifiedRef(schema, table);
  const ifExistsClause = ifExists ? 'IF EXISTS ' : '';
  const cascadeClause = cascade ? ' CASCADE' : '';
  const sql = `DROP TABLE ${ifExistsClause}${ref}${cascadeClause}`;
  return { sql, params: [] };
}

/**
 * Monta SQL de CREATE INDEX.
 *
 * - Auto-nomeia quando `name` e undefined: `idx_<table>_<col1>_<col2>...`
 *   sanitizado via `/[^a-zA-Z0-9_]/g -> '_'`, truncado a 63 chars (NAMEDATALEN).
 * - Somente btree em v1 (Zod restringe no caller; defesa em profundidade aqui).
 */
export function buildCreateIndex(input: {
  table: string;
  schema: string;
  columns: string[];
  unique: boolean;
  name?: string;
  method: 'btree';
}): BuiltSql {
  const { table, schema, columns, unique, method } = input;
  const ref = escapeQualifiedRef(schema, table);

  const indexName =
    input.name ??
    `idx_${table}_${columns.join('_')}`
      .replace(/[^a-zA-Z0-9_]/g, '_')
      .slice(0, 63);

  const uniqueClause = unique ? 'UNIQUE ' : '';
  const colList = columns.map((c) => escapeIdent(c)).join(', ');
  const sql = `CREATE ${uniqueClause}INDEX ${escapeIdent(indexName)} ON ${ref} USING ${method} (${colList})`;
  return { sql, params: [] };
}

/**
 * Monta SQL de DROP INDEX.
 */
export function buildDropIndex(input: {
  name: string;
  schema: string;
  ifExists: boolean;
}): BuiltSql {
  const { name, schema, ifExists } = input;
  const ref = escapeQualifiedRef(schema, name);
  const ifExistsClause = ifExists ? 'IF EXISTS ' : '';
  const sql = `DROP INDEX ${ifExistsClause}${ref}`;
  return { sql, params: [] };
}
