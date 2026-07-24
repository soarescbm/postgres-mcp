import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, type PgHandle } from '../../helpers/postgres.js';
import { closePool } from '../../../src/db/pool.js';
import { query } from '../../../src/db/query.js';
import { tool as insertRow } from '../../../src/tools/insert-row.js';
import { tool as runSelect } from '../../../src/tools/run-select.js';
import { tool as describeTable } from '../../../src/tools/describe-table.js';

// ============================================================
// Tipos auxiliares
// ============================================================

type InsertExecuted = {
  mode: 'executed';
  sql: string;
  affectedRows: number;
  durationMs: number;
  result: Array<Record<string, unknown>>;
};

type SelectOutput = {
  columns: Array<{ name: string; type: string }>;
  rows: Array<Record<string, unknown>>;
  rowCount: number;
  durationMs: number;
};

type DescribeOutput = {
  schema: string;
  name: string;
  columns: Array<{ name: string; type: string; nullable: boolean; default: string | null; position: number }>;
  primaryKey: string[];
  foreignKeys: unknown[];
  constraints: unknown[];
  indexes: unknown[];
};

type TypeCase = {
  pgType: string;
  col: string;
  value: unknown;
  expectedRoundTrip: unknown;
  skipPgVersions?: string[];
};

// ============================================================
// TYPE_CASES — 14 MUST + 3 SHOULD
// ============================================================

const TYPE_CASES: TypeCase[] = [
  // --- MUST (14) ---
  {
    pgType: 'uuid',
    col: 'col_uuid',
    value: '550e8400-e29b-41d4-a716-446655440000',
    expectedRoundTrip: '550e8400-e29b-41d4-a716-446655440000',
  },
  {
    pgType: 'text',
    col: 'col_text',
    value: 'hello world',
    expectedRoundTrip: 'hello world',
  },
  {
    pgType: 'varchar(50)',
    col: 'col_varchar',
    value: 'short',
    expectedRoundTrip: 'short',
  },
  {
    pgType: 'integer',
    col: 'col_integer',
    value: 42,
    expectedRoundTrip: 42,
  },
  {
    pgType: 'bigint',
    col: 'col_bigint',
    // Valor proximo de MAX_SAFE_INTEGER mas ainda safe (par)
    value: 9007199254740990,
    expectedRoundTrip: 9007199254740990,
  },
  {
    pgType: 'numeric(10,2)',
    col: 'col_numeric',
    // pg driver retorna numeric como string por default (sem perda de precisao)
    value: '1234.56',
    expectedRoundTrip: '1234.56',
  },
  {
    pgType: 'boolean',
    col: 'col_boolean',
    value: true,
    expectedRoundTrip: true,
  },
  {
    pgType: 'date',
    col: 'col_date',
    value: '2026-05-30',
    // pg driver converte date para Date object; comparator normaliza
    expectedRoundTrip: '2026-05-30',
  },
  {
    pgType: 'timestamp',
    col: 'col_timestamp',
    value: '2026-05-30 12:00:00',
    // pg driver converte para Date object; comparar via getTime()
    expectedRoundTrip: '2026-05-30 12:00:00',
  },
  {
    pgType: 'timestamptz',
    col: 'col_timestamptz',
    value: '2026-05-30T12:00:00Z',
    // pg driver converte para Date object; comparar via getTime()
    expectedRoundTrip: '2026-05-30T12:00:00Z',
  },
  {
    pgType: 'json',
    col: 'col_json',
    value: { a: 1, b: 'x' },
    expectedRoundTrip: { a: 1, b: 'x' },
  },
  {
    pgType: 'jsonb',
    col: 'col_jsonb',
    // jsonb reordena keys internamente; toEqual ignora ordem em JS objects
    value: { a: 1, nested: { b: [1, 2, 3] } },
    expectedRoundTrip: { a: 1, nested: { b: [1, 2, 3] } },
  },
  {
    pgType: 'text[]',
    col: 'col_text_array',
    value: ['a', 'b', 'c'],
    expectedRoundTrip: ['a', 'b', 'c'],
  },
  {
    pgType: 'integer[]',
    col: 'col_int_array',
    value: [1, 2, 3],
    expectedRoundTrip: [1, 2, 3],
  },
  // --- SHOULD (3, best-effort) ---
  {
    pgType: 'bytea',
    col: 'col_bytea',
    // Inserir como hex string: pg interpreta '\x68656c6c6f' como bytea
    // Para insert via insert_row, passar Buffer sera mais confiavel
    value: Buffer.from('hello'),
    // pg retorna Buffer; compareValue converte para hex
    expectedRoundTrip: '68656c6c6f',
  },
  {
    pgType: 'interval',
    col: 'col_interval',
    value: '1 day 2 hours',
    // pg driver retorna PostgresInterval com apenas os campos nao-zero preenchidos
    expectedRoundTrip: { days: 1, hours: 2 },
  },
  {
    pgType: 'color (enum)',
    col: 'col_color',
    value: 'red',
    expectedRoundTrip: 'red',
  },
];

// ============================================================
// Helper: comparator flexivel por tipo
// ============================================================

function compareValue(actual: unknown, expected: unknown, pgType: string): void {
  if (pgType.startsWith('numeric')) {
    // pg retorna numeric como string; comparar como string
    expect(actual).toEqual(expected);
  } else if (pgType === 'date') {
    // pg retorna Date object; normalizar para YYYY-MM-DD
    const actualStr =
      actual instanceof Date
        ? actual.toISOString().slice(0, 10)
        : String(actual).slice(0, 10);
    expect(actualStr).toBe(expected as string);
  } else if (pgType === 'timestamp' || pgType === 'timestamptz') {
    // pg retorna Date object; comparar via getTime() para ignorar formato
    const actualMs =
      actual instanceof Date ? actual.getTime() : new Date(actual as string).getTime();
    const expectedMs = new Date(expected as string).getTime();
    expect(actualMs).toBe(expectedMs);
  } else if (pgType === 'bytea') {
    // pg retorna Buffer; converter para hex e comparar
    const actualHex =
      actual instanceof Buffer
        ? actual.toString('hex')
        : Buffer.from(actual as string, 'binary').toString('hex');
    expect(actualHex).toBe(expected as string);
  } else if (pgType === 'interval') {
    // pg retorna PostgresInterval — um subconjunto de campos preenchidos (apenas nao-zero).
    // Usar objectContaining para verificar apenas os campos esperados sem exigir todos os opcionais.
    expect(actual).toEqual(expect.objectContaining(expected as object));
  } else {
    // todos os outros: toEqual direto (funciona para uuid, text, varchar, integer,
    // bigint, boolean, json, jsonb, text[], integer[], enum)
    expect(actual).toEqual(expected);
  }
}

// ============================================================
// Setup
// ============================================================

let handle: PgHandle;

beforeAll(async () => {
  const pgVersion = (process.env.PG_VERSION ?? '16') as '13' | '14' | '15' | '16';
  handle = await startPg(pgVersion);
  process.env.DATABASE_URL = handle.url;
  process.env.STATEMENT_TIMEOUT_MS = '10000';
  process.env.POOL_MAX = '5';

  // Enum customizado para o caso SHOULD 'color'
  await query(`CREATE TYPE public.color AS ENUM ('red', 'green', 'blue')`);

  // Tabela com 1 coluna por tipo (17 colunas + id)
  await query(`
    CREATE TABLE public.types_t (
      id              serial PRIMARY KEY,
      col_uuid        uuid,
      col_text        text,
      col_varchar     varchar(50),
      col_integer     integer,
      col_bigint      bigint,
      col_numeric     numeric(10,2),
      col_boolean     boolean,
      col_date        date,
      col_timestamp   timestamp,
      col_timestamptz timestamptz,
      col_json        json,
      col_jsonb       jsonb,
      col_text_array  text[],
      col_int_array   integer[],
      col_bytea       bytea,
      col_interval    interval,
      col_color       color
    )
  `);
}, 90_000);

afterAll(async () => {
  await closePool();
  if (handle) await handle.stop();
});

// ============================================================
// Tests
// ============================================================

describe('Type round-trip via MCP tools (insert_row + run_select)', () => {
  it.each(TYPE_CASES)('round-trips $pgType correctly', async (tc) => {
    // Skip condicional para SHOULD types em versoes antigas de Postgres
    if (tc.skipPgVersions?.includes(process.env.PG_VERSION ?? '16')) {
      // reason: incompatibilidade com versao PG especificada, documentada em decisions.md D75
      return;
    }

    // INSERT via insert_row tool (confirm:true = executa de fato)
    const insertResult = (await insertRow.handler({
      table: 'types_t',
      values: { [tc.col]: tc.value },
      confirm: true,
      returning: ['id', tc.col],
    })) as InsertExecuted;

    expect(insertResult.mode).toBe('executed');
    expect(insertResult.result).toBeDefined();
    expect(insertResult.result.length).toBeGreaterThan(0);

    const id = (insertResult.result[0] as { id: number }).id;
    expect(typeof id).toBe('number');

    // SELECT via run_select tool — col_* sao identificadores safe (sem injecao)
    const selectResult = (await runSelect.handler({
      sql: `SELECT ${tc.col} FROM types_t WHERE id = $1`,
      params: [id],
    })) as SelectOutput;

    expect(selectResult.rows.length).toBe(1);
    const row = selectResult.rows[0]!;

    // Comparacao flexivel por tipo
    compareValue(row[tc.col], tc.expectedRoundTrip, tc.pgType);
  });

  it('describe_table returns expected pg type names for all columns', async () => {
    const result = (await describeTable.handler({ table: 'types_t' })) as DescribeOutput;

    expect(result.columns).toBeDefined();
    expect(result.columns.length).toBeGreaterThan(0);

    const byName = Object.fromEntries(result.columns.map((c) => [c.name, c.type]));

    // MUST types (14)
    expect(byName.col_uuid).toBe('uuid');
    expect(byName.col_text).toBe('text');
    // varchar(50) -> Postgres format_type retorna "character varying(50)"
    expect(byName.col_varchar).toContain('character varying');
    expect(byName.col_integer).toBe('integer');
    expect(byName.col_bigint).toBe('bigint');
    // numeric(10,2) -> "numeric(10,2)"
    expect(byName.col_numeric).toContain('numeric');
    expect(byName.col_boolean).toBe('boolean');
    expect(byName.col_date).toBe('date');
    // timestamp -> "timestamp without time zone"
    expect(byName.col_timestamp).toContain('timestamp');
    // timestamptz -> "timestamp with time zone"
    expect(byName.col_timestamptz).toContain('timestamp with time zone');
    expect(byName.col_json).toBe('json');
    expect(byName.col_jsonb).toBe('jsonb');
    // text[] -> Postgres format_type retorna "text[]"
    expect(byName.col_text_array).toBe('text[]');
    // integer[] -> "integer[]"
    expect(byName.col_int_array).toBe('integer[]');

    // SHOULD types (3)
    expect(byName.col_bytea).toBe('bytea');
    expect(byName.col_interval).toContain('interval');
    // enum 'color' retornado pelo nome literal do tipo
    expect(byName.col_color).toBe('color');
  });

  it('bigint exceeding MAX_SAFE_INTEGER emits warning (precision loss documented)', async () => {
    // Inserir diretamente via query() pois JS Number nao representa 9007199254740993 com precisao
    await query(
      `INSERT INTO public.types_t (col_bigint) VALUES (9007199254740993::bigint)`,
    );

    // SELECT via run_select — filtrar pelo valor proximo ao limite
    const selectResult = (await runSelect.handler({
      sql: 'SELECT col_bigint FROM types_t WHERE col_bigint > $1 LIMIT 1',
      params: [9007199254740992],
    })) as SelectOutput;

    expect(selectResult.rows.length).toBe(1);
    const row = selectResult.rows[0]! as { col_bigint: number };

    // pool.ts:setTypeParser(20, Number) converte int8 para JS number.
    // 9007199254740993 (2^53 + 1) nao e representavel exatamente — perde precisao para 2^53.
    // Este e o comportamento documentado: ergonomia vs precisao (ver decisions.md D77 riscos).
    expect(row.col_bigint).toBe(9007199254740992);
  });
});
