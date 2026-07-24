# Plan 03 — list_indexes + list_constraints

**Wave:** W2 (paralelo com P02 e P04; depende de P01)
**Features cobertas:** FT07 (list_indexes), FT08 (list_constraints)
**Spec sections:** §3 tools list_indexes/list_constraints; §5 integration tests; §6 stops 2, 4
**Decisoes aplicadas:** D17, D18, D19, D20, D21, D22, D23 (assertTableExists para list_constraints), D24 (mappers)
**Dependencias:** P01 (`inputSchemaFromZod`, `assertTableExists`, `formatConstraint`, `formatIndex`)
**Sem conflito com P02/P04**

## Required Context
- `.planning/phases/F01-E02-schema-tools/spec.md` — §3, §5
- `.planning/phases/F01-E02-schema-tools/decisions.md` — D17-D24
- `.planning/context/domain.md` — pg_index, pg_constraint, pg_am
- `src/db/catalog.ts` (de P01)

---

## T03-1 — list_indexes

**Files (2):** `src/tools/list-indexes.ts` (new), `tests/integration/tools/list-indexes.test.ts` (new)

**Actions (4):**
1. Zod input: `z.object({ schema: z.string().optional().default('public'), table: z.string().optional().nullable() })`
2. Query: join `pg_index i` + `pg_class ic` (index relation) + `pg_class tc` (table relation) + `pg_namespace n` + `pg_am`. Colunas via `pg_get_indexdef(i.indexrelid)` extraindo parte entre `(...)`, OU mais robusto: array de `attname` ordenado por `i.indkey` array. Implementacao preferida: `SELECT ic.relname AS name, tc.relname AS table, n.nspname AS schema, ARRAY( SELECT a.attname FROM pg_catalog.pg_attribute a WHERE a.attrelid = tc.oid AND a.attnum = ANY(i.indkey) ORDER BY array_position(i.indkey::int[], a.attnum::int) ) AS columns, i.indisunique AS unique, am.amname AS method FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class ic ON ic.oid = i.indexrelid JOIN pg_catalog.pg_class tc ON tc.oid = i.indrelid JOIN pg_catalog.pg_namespace n ON n.oid = tc.relnamespace JOIN pg_catalog.pg_am am ON am.oid = ic.relam WHERE n.nspname = $1 AND ($2::text IS NULL OR tc.relname = $2) ORDER BY ic.relname`
3. Handler: aplicar `formatIndex` em cada row (mas `formatIndex` so retorna `name, columns, unique, method`; aqui adicionamos `table` e `schema` no objeto final)
4. Integration tests: (a) btree padrao; (b) unique; (c) composto (2 colunas, ordem preservada); (d) filtro por table; (e) schema sem indices -> `[]`

**Acceptance:**
- [ ] 5 integration tests verdes
- [ ] Colunas em ordem do indice (nao alfabetica)
- [ ] Cobertura `list-indexes.ts` >=80%

---

## T03-2 — list_constraints

**Files (2):** `src/tools/list-constraints.ts` (new), `tests/integration/tools/list-constraints.test.ts` (new)

**Actions (5):**
1. Zod input: `z.object({ table: z.string(), schema: z.string().optional().default('public') })`
2. Handler chama `assertTableExists(schema, table)` (P01) -> obtem `oid`; se nao existe, propaga `McpError TABLE_NOT_FOUND` (D21)
3. Query: `SELECT con.conname AS name, con.contype::text AS contype, ARRAY( SELECT a.attname FROM pg_catalog.pg_attribute a WHERE a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey) ORDER BY array_position(con.conkey::int[], a.attnum::int) ) AS columns, pg_catalog.pg_get_constraintdef(con.oid) AS definition FROM pg_catalog.pg_constraint con WHERE con.conrelid = $1::oid ORDER BY con.conname` (recebe `oid` como parametro)
4. Mapper: `contype` -> tipo string (`'p'` -> `'PRIMARY KEY'`, `'u'` -> `'UNIQUE'`, `'f'` -> `'FOREIGN KEY'`, `'c'` -> `'CHECK'`); usar `formatConstraint` de P01
5. Integration tests: PK; UNIQUE; FK simples; FK composta; CHECK; tabela inexistente -> `TABLE_NOT_FOUND`

**Acceptance:**
- [ ] 6 integration tests verdes (incluindo TABLE_NOT_FOUND)
- [ ] `definition` preservada para CHECK (string igual ao que `pg_get_constraintdef` retorna)
- [ ] Cobertura `list-constraints.ts` >=80%

---

## Stop conditions herdadas (spec §6)
- Se `con.conkey` tiver `NULL` em algum elemento (impossivel em pratica), pular row e logar warn — nao crashear
- Se contype retornar caractere fora de p/u/f/c (ex.: 'x' = exclusion constraint), mapear como `'OTHER'` com `definition` preservado, nao falhar (defer cobertura a v1.x)
