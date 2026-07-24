/**
 * Utilitarios para escape seguro de identificadores SQL (schema, table, column).
 * Segue a regra de quoted identifiers do Postgres: envolver em aspas duplas
 * e duplicar aspas duplas internas.
 */

/**
 * Escapa um identificador SQL para uso seguro em queries dinamicas.
 * Retorna o identificador envolvido em aspas duplas com escape de aspas internas.
 *
 * @throws {Error} se o identificador for invalido (vazio ou contem NUL byte)
 */
export function escapeIdent(s: string): string {
  if (typeof s !== 'string' || s === '' || s.includes('\0')) {
    throw new Error('Invalid identifier');
  }
  return '"' + s.replace(/"/g, '""') + '"';
}

/**
 * Retorna a referencia qualificada `"schema"."table"` com ambos os
 * identificadores devidamente escapados.
 */
export function escapeQualifiedRef(schema: string, table: string): string {
  return escapeIdent(schema) + '.' + escapeIdent(table);
}
