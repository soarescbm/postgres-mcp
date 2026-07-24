# Plan 01 — Type coverage round-trip via tools MCP

**Wave:** W1 (paralelo com P02)
**Feature(s) cobertas:** FT22 (Type coverage)
**Spec sections:** §2 entregavel 2; §3 TYPE_CASES + compareValue; §5 ≥17 testes; §6 stops 1/2/6; §7 prohibitions
**Decisoes aplicadas:** D74 (it.each parametrizado), D75 (skipIf por versao para SHOULD)
**Dependencias:** F03 done (14 tools); `tests/helpers/postgres.ts` (`startPg`); `src/tools/{insert-row,run-select,describe-table}.ts`

## Required Context
- `.planning/phases/F04-E07-test-matrix/spec.md` — §3 lista de 14 MUST + 3 SHOULD; §5 ACs
- `.planning/phases/F04-E07-test-matrix/decisions.md` — D74, D75
- `src/tools/insert-row.ts`, `src/tools/run-select.ts`, `src/tools/describe-table.ts` (consumidos via handler direto)
- `src/db/query.ts` (para `CREATE TYPE color AS ENUM` no setup)
- `tests/integration/tools/insert-row.test.ts` (pattern de setup com Testcontainer)

---

## T01-1 — `tests/integration/types/round-trip.test.ts`

**Files (1):** `tests/integration/types/round-trip.test.ts` (new)

**Actions (7):**

1. **Setup (`beforeAll`):** `startPg(process.env.PG_VERSION ?? '16')`; set env; criar:
   ```sql
   -- Enum customizado (SHOULD case)
   CREATE TYPE public.color AS ENUM ('red', 'green', 'blue');

   -- Tabela com 1 coluna por tipo (17 colunas)
   CREATE TABLE public.types_t (
     id serial PRIMARY KEY,
     col_uuid uuid,
     col_text text,
     col_varchar varchar(50),
     col_integer integer,
     col_bigint bigint,
     col_numeric numeric(10,2),
     col_boolean boolean,
     col_date date,
     col_timestamp timestamp,
     col_timestamptz timestamptz,
     col_json json,
     col_jsonb jsonb,
     col_text_array text[],
     col_int_array integer[],
     col_bytea bytea,
     col_interval interval,
     col_color color
   );
   ```
   `afterAll`: `closePool()` + `pg.stop()`.
   **Sem `beforeEach`** — cada caso usa coluna distinta, sem colisao (insere row nova por caso).

2. **`TYPE_CASES` array com 17 entradas:**
   ```ts
   type TypeCase = {
     pgType: string;            // label para test name
     col: string;               // coluna em types_t
     value: unknown;            // valor para INSERT via insert_row
     expectedRoundTrip: unknown; // valor esperado de volta via run_select
     skipPgVersions?: string[]; // ex: ['13','14'] para SHOULD types em PG antigo
   };
   const TYPE_CASES: TypeCase[] = [
     { pgType: 'uuid', col: 'col_uuid', value: '550e8400-e29b-41d4-a716-446655440000', expectedRoundTrip: '550e8400-e29b-41d4-a716-446655440000' },
     { pgType: 'text', col: 'col_text', value: 'hello world', expectedRoundTrip: 'hello world' },
     { pgType: 'varchar(50)', col: 'col_varchar', value: 'short', expectedRoundTrip: 'short' },
     { pgType: 'integer', col: 'col_integer', value: 42, expectedRoundTrip: 42 },
     { pgType: 'bigint', col: 'col_bigint', value: 9007199254740990, expectedRoundTrip: 9007199254740990 },
     { pgType: 'numeric(10,2)', col: 'col_numeric', value: '1234.56', expectedRoundTrip: '1234.56' },
     { pgType: 'boolean', col: 'col_boolean', value: true, expectedRoundTrip: true },
     { pgType: 'date', col: 'col_date', value: '2026-05-30', expectedRoundTrip: /* see comparator */ },
     { pgType: 'timestamp', col: 'col_timestamp', value: '2026-05-30 12:00:00', expectedRoundTrip: /* see */ },
     { pgType: 'timestamptz', col: 'col_timestamptz', value: '2026-05-30T12:00:00Z', expectedRoundTrip: /* see */ },
     { pgType: 'json', col: 'col_json', value: { a: 1, b: 'x' }, expectedRoundTrip: { a: 1, b: 'x' } },
     { pgType: 'jsonb', col: 'col_jsonb', value: { a: 1, nested: { b: [1,2,3] } }, expectedRoundTrip: { a: 1, nested: { b: [1,2,3] } } },
     { pgType: 'text[]', col: 'col_text_array', value: ['a', 'b', 'c'], expectedRoundTrip: ['a', 'b', 'c'] },
     { pgType: 'integer[]', col: 'col_int_array', value: [1, 2, 3], expectedRoundTrip: [1, 2, 3] },
     // SHOULD (best-effort)
     { pgType: 'bytea', col: 'col_bytea', value: Buffer.from('hello').toString('hex'), expectedRoundTrip: /* hex */ },
     { pgType: 'interval', col: 'col_interval', value: '1 day 2 hours', expectedRoundTrip: { days: 1, hours: 2 } },
     { pgType: 'color (enum)', col: 'col_color', value: 'red', expectedRoundTrip: 'red' },
   ];
   ```

3. **Helper `compareValue(actual, expected, pgType)`** — comparator flexivel:
   - `numeric`: compara como string `toEqual`
   - `date`: aceita string `YYYY-MM-DD` ou Date object; normalizar via `new Date(actual).toISOString().slice(0,10) === expected`
   - `timestamp`/`timestamptz`: comparar via `new Date(actual).getTime() === new Date(expected).getTime()`
   - `bytea`: comparar como hex string
   - `interval`: deep equal objeto `{ days, hours, ... }` (pg-types parser)
   - outros: `toEqual` direto

4. **Test loop principal (`it.each(TYPE_CASES)`)** — `round-trips %s value correctly`:
   ```ts
   it.each(TYPE_CASES)('round-trips $pgType correctly', async (tc) => {
     // Skip condicional para SHOULD em PG antigo
     if (tc.skipPgVersions?.includes(process.env.PG_VERSION ?? '16')) {
       return;  // ou it.skip equivalent — checar API vitest
     }

     // INSERT via insert_row tool
     const insertResult = await insertRow.handler({
       table: 'types_t',
       values: { [tc.col]: tc.value },
       confirm: true,
       returning: ['id', tc.col],
     });
     expect((insertResult as { mode: string }).mode).toBe('executed');

     // SELECT via run_select tool
     const id = ((insertResult as { result: Array<Record<string, unknown>> }).result[0] as { id: number }).id;
     const selectResult = await runSelect.handler({
       sql: `SELECT ${escapeColIdent(tc.col)} FROM types_t WHERE id = $1`,
       params: [id],
     });
     const row = (selectResult as { rows: Array<Record<string, unknown>> }).rows[0]!;
     compareValue(row[tc.col], tc.expectedRoundTrip, tc.pgType);
   });
   ```

5. **Test secundario de `describe_table` (1 unico test apos os 17):** chamar `describe_table { table: 'types_t' }` e validar que `columns[X].type` matchea cada `pgType` esperado em PT-BR para cada coluna. Loop sobre `TYPE_CASES` verificando `byName[tc.col].type` contem keyword (`'text'`, `'integer'`, `'jsonb'`, etc.). Validacao dupla per spec §5.

6. **Test de `bigint` MAX_SAFE_INTEGER overflow** (1 extra): inserir `9007199254740993` (excede `Number.MAX_SAFE_INTEGER`) → SELECT retorna `9007199254740992` + warning em stderr `int8 value exceeds Number.MAX_SAFE_INTEGER`. Prova invariante de F01-E01 `setTypeParser(20, Number)` ainda intacta.

7. Verificacao:
   ```bash
   PG_VERSION=16 npx vitest run tests/integration/types/round-trip.test.ts --no-file-parallelism
   ```
   Esperado: 17 round-trip + 1 describe_table + 1 bigint overflow = 19 tests verde. Tempo < 30s.

**Acceptance:**
- [ ] `npm run typecheck && npm run lint` zero
- [ ] 17+ casos round-trip em it.each verde em PG 16
- [ ] describe_table cross-check passa para todos 17 tipos
- [ ] bigint MAX_SAFE_INTEGER warning emitido em stderr
- [ ] Tempo da suite < 30s
- [ ] (Opcional, manual) PG 13/14/15 sequenciais — best-effort, falhas em SHOULD types documentadas

---

## Stop conditions herdadas (spec §6)
- **Stop #1** (tipo MUST nao round-trip em PG 16): falha critica do serializador
- **Stop #2** (tipo MUST falha em PG antigo mas funciona em 16): documentar e skipar com `skipPgVersions`
- **Stop #6** (jsonb deep equal falha por ordem): comparator usa `toEqual` que ignora ordem em JS objects

## Notas
- `describe_table` cross-check garante que o formato do tipo retornado pela tool e consistente — sem reformatar
- bigint test e regression do parser registrado em `pool.ts:9-15` (F01-E01)
- `enum (color)` tipo retornado por `describe_table.columns[X].type` sera o nome literal `'color'` ou `'public.color'` — verificar e ajustar assertion
