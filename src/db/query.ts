import type { FieldDef, QueryResultRow } from 'pg';
import { getPool } from './pool.js';
import { wrapDbError } from './errors.js';

export type QueryField = {
  name: string;
  dataTypeID: number;
};

export type QueryResult<T extends QueryResultRow> = {
  rows: T[];
  rowCount: number;
  fields: QueryField[];
};

export async function query<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params: ReadonlyArray<unknown> = [],
): Promise<QueryResult<T>> {
  try {
    const result = await getPool().query<T>(sql, [...params]);
    const fields: QueryField[] = (result.fields ?? []).map((f: FieldDef) => ({
      name: f.name,
      dataTypeID: f.dataTypeID,
    }));
    return { rows: result.rows, rowCount: result.rowCount ?? 0, fields };
  } catch (err) {
    throw wrapDbError(err);
  }
}
