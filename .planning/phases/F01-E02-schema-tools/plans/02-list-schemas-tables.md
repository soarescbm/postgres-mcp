# Plan 02 — list_schemas + list_tables

**Wave:** W2 (paralelo com P03 e P04; depende de P01)
**Features cobertas:** FT04 (list_schemas), FT05 (list_tables)
**Spec sections:** §3 tools list_schemas/list_tables; §5 integration tests; §6 stops 3 (lentidao em DB grande)
**Decisoes aplicadas:** D17 (pg_catalog), D18 ($1 params), D19 (Zod), D20 (default public), D21 (schema invalido -> []), D22 (camelCase)
**Dependencias:** P01 (`inputSchemaFromZod`)
**Sem conflito de arquivos com P03/P04 (cada plan toca arquivos disjuntos)**

## Required Context
- `.planning/phases/F01-E02-schema-tools/spec.md` — §3, §5
- `.planning/phases/F01-E02-schema-tools/decisions.md` — D17-D22
- `.planning/context/domain.md` — pg_namespace, pg_class
- `src/db/query.ts`, `src/tools/registry.ts` (com `inputSchemaFromZod` ja em P01)

---

## T02-1 — list_schemas

**Files (2):** `src/tools/list-schemas.ts` (new), `tests/integration/tools/list-schemas.test.ts` (new)

**Actions (4):**
1. Zod input: `const inputZod = z.object({ include_system: z.boolean().optional().default(false) })`. Export `type Input = z.infer<typeof inputZod>`
2. Handler: parse args via `inputZod.parse(args)`; query `SELECT nspname AS name, pg_catalog.pg_get_userbyid(nspowner) AS owner FROM pg_catalog.pg_namespace WHERE ($1::bool OR (nspname NOT LIKE 'pg\\_%' ESCAPE '\\' AND nspname <> 'information_schema')) ORDER BY nspname`; map rows para `{ name, owner }`
3. Export `tool = defineTool({ name: 'list_schemas', description: 'List Postgres schemas in the database', inputSchema: inputSchemaFromZod(inputZod), handler })`
4. Integration tests (3 casos): (a) default oculta `pg_*` + `information_schema`, mostra `public`; (b) `include_system=true` mostra `pg_catalog`, `information_schema` etc; (c) ordenacao alfabetica verificada

**Acceptance:**
- [ ] Tool retorna `[{ name, owner }]` em formato JSON
- [ ] 3 testes integration verdes
- [ ] Latency <500ms

---

## T02-2 — list_tables

**Files (2):** `src/tools/list-tables.ts` (new), `tests/integration/tools/list-tables.test.ts` (new)

**Actions (5):**
1. Zod input: `z.object({ schema: z.string().optional().default('public'), include_views: z.boolean().optional().default(false) })`
2. Query base: `SELECT c.relname AS name, n.nspname AS schema, CASE c.relkind WHEN 'r' THEN 'table' WHEN 'v' THEN 'view' WHEN 'm' THEN 'materialized_view' END AS type, c.reltuples::bigint AS row_estimate FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = $1 AND c.relkind IN ('r','p'${include_views ? ",'v','m'" : ''}) ORDER BY c.relname`. **Nao** concatenar `relkind` por seguranca: passe lista completa e filtre no WHERE com `IN ($2, $3, $4, $5)` com placeholders condicionais OU use `ANY($2::char[])` — implementacao escolhe `ANY($2::"char"[])` (mais limpo)
3. Handler: parse args, mapear row -> `{ name, schema, type, rowEstimate: Number(row_estimate) }`. `reltuples` pode ser `-1` para tabelas nunca analisadas — converter para `0` nesses casos com fallback
4. Schema inexistente -> array vazio (D21)
5. Integration tests (5 casos): (a) tabela simples no `public`; (b) view com `include_views=true`; (c) materialized view; (d) schema vazio -> `[]`; (e) ordering por nome; (f) bonus: criar 50 tabelas e medir p95 latency <500ms

**Acceptance:**
- [ ] 5+ integration tests verdes
- [ ] Latency p95 <500ms para 50+ tabelas
- [ ] `rowEstimate` >= 0 em todos os retornos

---

## Stop conditions herdadas (spec §6)
- Se `reltuples` retornar valores absurdos (>2^53), revisar Numero parsing
- Se `ANY($2::"char"[])` falhar no driver pg em alguma versao, fallback para condicional `IN` literal validado por whitelist
