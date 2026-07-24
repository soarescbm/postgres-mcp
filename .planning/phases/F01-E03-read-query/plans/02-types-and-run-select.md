# Plan 02 — types-map + run_select tool + smoke

**Wave:** W2 (sequencial; depende de P01)
**Features cobertas:** FT10 (run_select)
**Spec sections:** §3 entidades types-map + run_select; §4 output shape; §5 integration tests + smoke; §6 stops 3, 4; §8 DoD
**Decisoes aplicadas:** D34 (output `name + type`), D35 (OIDs estaticos), D36 (EXPLAIN wrap), D37 (sem limite v1), D38 (>=6 integration tests)
**Dependencias:** P01 (`isReadOnlyQuery`); F01-E02 (`inputSchemaFromZod`, `wrapDbError`, `query`)
**Saidas:** sexta tool registrada; smoke valida 6 tools

## Required Context
- `.planning/phases/F01-E03-read-query/spec.md` — §3, §4, §5, §6, §8
- `.planning/phases/F01-E03-read-query/decisions.md` — D34-D38
- `src/tools/registry.ts` (com `inputSchemaFromZod`), `src/db/query.ts`, `src/db/errors.ts`, `src/db/sql-validator.ts` (de P01)

---

## T02-1 — types-map.ts + unit tests

**Files (2):** `src/db/types-map.ts` (new), `tests/unit/types-map.test.ts` (new)

**Actions (4):**
1. Static map: `Record<number, string>` com 19 OIDs (D35): `16:'boolean', 17:'bytea', 20:'bigint', 21:'smallint', 23:'integer', 25:'text', 700:'real', 701:'double precision', 1043:'varchar', 1082:'date', 1083:'time', 1114:'timestamp', 1184:'timestamptz', 1186:'interval', 1700:'numeric', 2950:'uuid', 114:'json', 3802:'jsonb', 142:'xml'`
2. Array OID handling: map de `<element_oid>:<array_oid>` para tipos comuns (ex.: 1009 = text[], 1007 = int[], 1016 = bigint[], 1115 = timestamp[], 1185 = timestamptz[], 2951 = uuid[], 199 = json[], 3807 = jsonb[]). Export `resolveTypeName(oid: number): string` que: (a) checa map basico; (b) checa array map; (c) fallback `oid:${N}`
3. Unit tests: cada OID basico, cada array, OID desconhecido (ex.: 99999) retorna `oid:99999`, edge cases (oid: 0, negativo)
4. Cobertura `src/db/types-map.ts` >=80%

**Acceptance:**
- [ ] `resolveTypeName(23)` retorna `'integer'`
- [ ] `resolveTypeName(2950)` retorna `'uuid'`
- [ ] `resolveTypeName(1009)` retorna `'text[]'`
- [ ] `resolveTypeName(99999)` retorna `'oid:99999'`
- [ ] Unit tests verdes (10+)

---

## T02-2 — run-select.ts + barrel

**Files (2):** `src/tools/run-select.ts` (new), `src/tools/index.ts` (modify)

**Actions (5):**
1. Zod input: `z.object({ sql: z.string().min(1), params: z.array(z.unknown()).optional().default([]), explain: z.boolean().optional().default(false) })`
2. Handler:
   - Parse input via Zod
   - Validar via `isReadOnlyQuery(input.sql)`; se nao OK, throw `new McpError(ErrorCode.InvalidParams, reason, { code: 'INVALID_QUERY' })`
   - Se `input.explain`, prepend `'EXPLAIN (FORMAT JSON) '` ao SQL (D36)
   - Medir `Date.now()` antes/depois; chamar `query(sql, params)`; capturar `durationMs`
   - Resolver `result.fields` para `columns: [{ name, type: resolveTypeName(dataTypeID) }]`
3. **Bug conhecido:** `query()` de `src/db/query.ts` retorna `QueryResult<T>` mas NAO expoe `fields`. Solucao: ou (a) acessar `getPool().query` diretamente em run_select (bypassa o helper), ou (b) ampliar `QueryResult` para incluir `fields`. **Escolha:** (b) — ampliar `QueryResult` em `src/db/query.ts` para incluir `fields: Array<{ name: string; dataTypeID: number }>` (campos do pg). Atualizar `query.ts` para passar `result.fields` adiante. Isso e modificacao em arquivo de F01-E01 — atualizar **registrar como deviation** no execution summary
4. Tool definition: `defineTool({ name: 'run_select', description: 'Execute a read-only SQL query (SELECT or EXPLAIN). Multi-statement and non-SELECT queries are rejected via AST validation. v1 has no row limit — use LIMIT in your SQL.', inputSchema: inputSchemaFromZod(inputZod), handler })`
5. Barrel `src/tools/index.ts`: adicionar `import { tool as runSelect } from './run-select.js'`; inserir em ordem alfabetica (entre `list_tables` e... `run_select` ficaria depois de todos pois `r` > `l`). Array final: `[describeTable, listConstraints, listIndexes, listSchemas, listTables, runSelect]`

**Acceptance:**
- [ ] `tsc --noEmit` zero
- [ ] `tools` array tem 6 entries em ordem alfabetica
- [ ] Build gera `dist/tools/run-select.js`

---

## T02-3 — Integration tests + smoke

**Files (2):** `tests/integration/tools/run-select.test.ts` (new), `tests/integration/server.test.ts` (modify)

**Actions (6):**
1. Integration test setup: `startPg('16')`, fixture tables (`CREATE TABLE public.items (id serial PRIMARY KEY, name text, data jsonb, ts timestamptz DEFAULT now())`; `INSERT INTO items (name, data) VALUES ('a', '{"x":1}'::jsonb), ('b', '{"x":2}'::jsonb)`)
2. Test #1: `SELECT 1::int AS x` -> `{ columns: [{name:'x', type:'integer'}], rows: [{x:1}], rowCount: 1, durationMs: <number> }`
3. Test #2: params `SELECT $1::int + $2::int AS sum` com `[2, 3]` -> `{ sum: 5 }`
4. Test #3: tipos variados `SELECT id, name, data, ts FROM items` -> columns com types `integer`, `text`, `jsonb`, `timestamptz`
5. Test #4: EXPLAIN — `{ sql: 'SELECT * FROM items', explain: true }` -> result rows tem `Plan` (JSON do EXPLAIN)
6. Test #5: rejeicao — `{ sql: 'DELETE FROM items' }` -> throws McpError com `data.code: 'INVALID_QUERY'`. Test #6: syntax error — `{ sql: 'SELE 1' }` -> throws McpError (INVALID_QUERY pelo validator OU DATABASE_ERROR/INVALID_QUERY pelo wrapDbError). Em `tests/integration/server.test.ts`: atualizar test "tools/list returns N tools" para esperar **6** tools com `run_select` na lista alfabetica

**Acceptance:**
- [ ] 6 integration tests verdes
- [ ] Smoke test atualizado para 6 tools verde
- [ ] `npm run test:coverage` >=70% global; `src/tools/run-select.ts` >=85%; `src/db/sql-validator.ts` >=85%
- [ ] Final smoke MCP run `tools/call run_select` com `SELECT 42 AS answer` retorna JSON valido com `columns: [{name:'answer', type:'integer'}], rows: [{answer:42}]`

---

## Stop conditions herdadas (spec §6)
- Se `fields` shape do pg.QueryResult mudar em pg@8.20+ comparado ao docs assumidos, parar e re-checar (`result.fields` deveria ser `Array<FieldDef>` com `.name` e `.dataTypeID`)
- Se um tipo do test #3 (jsonb, timestamptz) cair em `oid:N` em vez do nome, expandir `types-map.ts`
- Se EXPLAIN wrap quebrar com SELECT mais complexo (e.g., CTE), revisar D36
