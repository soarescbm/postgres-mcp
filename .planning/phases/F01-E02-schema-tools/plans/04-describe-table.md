# Plan 04 — describe_table (the heavy one)

**Wave:** W2 (paralelo com P02 e P03; depende de P01)
**Features cobertas:** FT06 (describe_table)
**Spec sections:** §3 tool describe_table; §4 output shape detalhado; §5 integration tests; §6 stops 1, 2, 4
**Decisoes aplicadas:** D17, D18, D19, D20, D22, D23 (assertTableExists), D24 (mappers), D27 (FK onDelete/onUpdate), D28 (format_type)
**Dependencias:** P01 (helpers + mappers + assertTableExists)
**Sem conflito com P02/P03**

## Required Context
- `.planning/phases/F01-E02-schema-tools/spec.md` — §3, §4 (shape exato), §6
- `.planning/phases/F01-E02-schema-tools/decisions.md` — D23, D24, D27, D28
- `.planning/context/domain.md` — pg_attribute, pg_attrdef, pg_constraint, pg_index
- `src/db/catalog.ts` (de P01)

---

## T04-1 — Colunas + PK

**Files (2):** `src/tools/describe-table.ts` (new, parcial), `tests/integration/tools/describe-table.test.ts` (new, scenarios basicos)

**Actions (5):**
1. Zod input: `z.object({ table: z.string(), schema: z.string().optional().default('public') })`. Tool def export.
2. Handler: chama `assertTableExists(schema, table)` para obter oid; se falhar, propaga TABLE_NOT_FOUND
3. Columns query: `SELECT a.attname AS name, pg_catalog.format_type(a.atttypid, a.atttypmod) AS type, NOT a.attnotnull AS nullable, pg_catalog.pg_get_expr(d.adbin, d.adrelid) AS default, a.attnum AS position FROM pg_catalog.pg_attribute a LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid = $1::oid AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum`
4. PK query: `SELECT ARRAY( SELECT a.attname FROM pg_catalog.pg_attribute a WHERE a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey) ORDER BY array_position(con.conkey::int[], a.attnum::int) ) AS columns FROM pg_catalog.pg_constraint con WHERE con.conrelid = $1::oid AND con.contype = 'p' LIMIT 1`. Se zero rows -> `primaryKey: []`
5. Skeleton de handler retorna `{ schema, name, columns, primaryKey, foreignKeys: [], constraints: [], indexes: [] }` por enquanto (FK/constraints/indexes ficam para T04-2). Integration tests basicos: tabela com 3 colunas e PK simples; tabela sem PK -> primaryKey=[]; tabela inexistente -> TABLE_NOT_FOUND

**Acceptance:**
- [ ] Handler retorna shape completo (campos vazios por enquanto)
- [ ] 3 integration tests basicos verdes
- [ ] `format_type` cobre uuid, varchar(50), numeric(10,2), timestamptz, jsonb

---

## T04-2 — FKs + Constraints + Indexes

**Files (2):** `src/tools/describe-table.ts` (extend), `tests/integration/tools/describe-table.test.ts` (extend)

**Actions (4):**
1. **FKs query** (contype 'f'): `SELECT con.conname AS name, ARRAY( SELECT a.attname FROM pg_catalog.pg_attribute a WHERE a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey) ORDER BY array_position(con.conkey::int[], a.attnum::int) ) AS columns, fn.nspname AS ref_schema, fc.relname AS ref_table, ARRAY( SELECT a.attname FROM pg_catalog.pg_attribute a WHERE a.attrelid = con.confrelid AND a.attnum = ANY(con.confkey) ORDER BY array_position(con.confkey::int[], a.attnum::int) ) AS ref_columns, con.confdeltype AS on_delete, con.confupdtype AS on_update FROM pg_catalog.pg_constraint con JOIN pg_catalog.pg_class fc ON fc.oid = con.confrelid JOIN pg_catalog.pg_namespace fn ON fn.oid = fc.relnamespace WHERE con.conrelid = $1::oid AND con.contype = 'f'`. Mapper: `'a'`->NO ACTION, `'r'`->RESTRICT, `'c'`->CASCADE, `'n'`->SET NULL, `'d'`->SET DEFAULT (D27)
2. **Outros constraints (UNIQUE 'u', CHECK 'c')**: `SELECT con.conname AS name, CASE con.contype WHEN 'u' THEN 'UNIQUE' WHEN 'c' THEN 'CHECK' END AS type, pg_catalog.pg_get_constraintdef(con.oid) AS definition FROM pg_catalog.pg_constraint con WHERE con.conrelid = $1::oid AND con.contype IN ('u','c') ORDER BY con.conname`
3. **Indexes query**: similar a list_indexes mas filtrada por `i.indrelid = $1::oid`; retorna `{ name, columns, unique, method }` (sem table/schema porque ja sao implicitos)
4. Aggregator: paraleliza as 3 queries com `Promise.all` (4 queries totais incluindo PK de T04-1 — pode reduzir para 3 paralelas separando colunas que ja tem oid) e monta o output shape completo

**Acceptance:**
- [ ] FK com `onDelete: 'CASCADE'` aparece corretamente em integration test
- [ ] UNIQUE + CHECK em `constraints` array
- [ ] Indexes em ordem alfabetica
- [ ] `npm run typecheck && npm run lint` zero

---

## T04-3 — Cobertura comprehensive (integration)

**Files (1):** `tests/integration/tools/describe-table.test.ts` (expand)

**Actions (7):**
1. PK simples (1 coluna) — verifica `primaryKey: ['id']`
2. PK composta (2 colunas) — verifica ordem
3. FK com `ON DELETE CASCADE` — verifica `onDelete: 'CASCADE'`
4. FK com `ON DELETE SET NULL` + `ON UPDATE NO ACTION`
5. UNIQUE constraint + CHECK constraint coexistindo
6. Multiplos indexes (3+, incluindo unique e composto)
7. TABLE_NOT_FOUND em tabela inexistente (afirma `error.data.code === 'TABLE_NOT_FOUND'`)

**Acceptance:**
- [ ] 7 integration tests novos verdes (alem dos 3 de T04-1)
- [ ] Latency total da suite <30s
- [ ] Cobertura `describe-table.ts` >=85%

---

## Stop conditions herdadas (spec §6)
- Se `format_type` retornar `???` para algum tipo do test setup, parar — pode indicar dependencia de extension nao carregada (PostGIS, citext)
- Se FK composta retornar columns em ordem errada (ex.: `(b, a)` quando schema e `(a, b)`), parar e revisar `array_position(con.conkey::int[], a.attnum::int)` — o cast `::int[]` pode estar pegando o lado errado
