// Map of Postgres OID -> human-readable type name.
// Source: src/include/catalog/pg_type.dat in Postgres source. Covers the most common types
// used in dev workloads. Unknown OIDs fall back to `oid:<N>`.

const TYPE_OID_MAP: Record<number, string> = {
  16: 'boolean',
  17: 'bytea',
  20: 'bigint',
  21: 'smallint',
  23: 'integer',
  25: 'text',
  114: 'json',
  142: 'xml',
  700: 'real',
  701: 'double precision',
  1043: 'varchar',
  1082: 'date',
  1083: 'time',
  1114: 'timestamp',
  1184: 'timestamptz',
  1186: 'interval',
  1700: 'numeric',
  2950: 'uuid',
  3802: 'jsonb',
};

const ARRAY_OID_MAP: Record<number, string> = {
  143: 'xml[]',
  199: 'json[]',
  1000: 'boolean[]',
  1001: 'bytea[]',
  1005: 'smallint[]',
  1007: 'integer[]',
  1009: 'text[]',
  1014: 'char[]',
  1015: 'varchar[]',
  1016: 'bigint[]',
  1021: 'real[]',
  1022: 'double precision[]',
  1115: 'timestamp[]',
  1182: 'date[]',
  1183: 'time[]',
  1185: 'timestamptz[]',
  1187: 'interval[]',
  1231: 'numeric[]',
  2951: 'uuid[]',
  3807: 'jsonb[]',
};

export function resolveTypeName(oid: number): string {
  const basic = TYPE_OID_MAP[oid];
  if (basic !== undefined) return basic;
  const arr = ARRAY_OID_MAP[oid];
  if (arr !== undefined) return arr;
  return `oid:${oid}`;
}
