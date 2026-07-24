# Plan 02 — `insert_row` tool

**Wave:** W2 (paralelo com P03/P04; depende de P01)
**Feature(s) cobertas:** FT13 (insert_row)
**Spec sections:** §2 entregavel 1; §3 schema Zod insert_row; §5 integration tests minimo 7; §6 stops #1/#3/#5/#6; §7 prohibitions
**Decisoes aplicadas:** D49 (orchestration), D52 (NOT NULL warnings), D55 (RETURNING so em insert), D56 (Zod strict), D58 (integration por tool)
**Dependencias:** P01 completo (`buildInsertSql`, `findRequiredColumns`); F02-E04 (`withDryRun`, `previewPlan`)

## Required Context
- `.planning/phases/F02-E05-dml-tools/spec.md` — §3 schema insert_row, §5 ACs de insert-row.test.ts
- `.planning/phases/F02-E05-dml-tools/decisions.md` — D52, D55, D58
- `src/db/dml-sql.ts` (de P01 T01-2 — `buildInsertSql`)
- `src/db/catalog.ts` (de P01 T01-1 — `findRequiredColumns`; existing — `assertTableExists`)
- `src/db/dry-run.ts` (`withDryRun`)
- `src/db/preview.ts` (`previewPlan`)
- `src/tools/run-select.ts` (padrao de `defineTool` + `inputSchemaFromZod` + Zod parse no handler)

---

## T02-1 — `insert-row.ts` tool + integration tests

**Files (2):** `src/tools/insert-row.ts` (new), `tests/integration/tools/insert-row.test.ts` (new)

**Actions (7):**
1. `src/tools/insert-row.ts`:
   - Zod schema `.strict()`:
     ```ts
     const inputZod = z.object({
       table: z.string().min(1),
       schema: z.string().default('public'),
       values: z.record(z.unknown()),
       returning: z.array(z.string()).default(['*']),
       confirm: z.boolean().default(false),
     }).strict();
     ```
   - Handler: parse input → `assertTableExists(input.schema, input.table)` retorna `{oid}` → consultar `findRequiredColumns(oid)` → construir `warnings: string[]` para colunas required ausentes em `values` sem default → chamar `withDryRun({ confirm, build, preview, execute })`:
     - `build`: retorna `buildInsertSql(schema, table, values, returning)`
     - `preview`: `estimatedRows: 1` (single row); `plan: await previewPlan(sql, params)`; `warnings` (concatenadas das de NOT NULL)
     - `execute`: `query(sql, params)` → retorna `{ result: r.rows, affectedRows: r.rowCount ?? 0 }`
   - Export `tool` via `defineTool({ name: 'insert_row', description, inputSchema: inputSchemaFromZod(inputZod), handler })`
2. Description detalhada: cita dry-run obrigatorio, RETURNING default `*`, behavior de `values = {}` (DEFAULT VALUES), warnings de NOT NULL.
3. Setup do integration test (`beforeAll`): `startPg('16')`; `CREATE TABLE public.items (id serial PRIMARY KEY, name text NOT NULL, qty int DEFAULT 0, note text)`. `afterAll`: `closePool` + `pg.stop`. `beforeEach`: `TRUNCATE public.items RESTART IDENTITY` (idempotente).
4. Test cases (7+):
   - **Happy path INSERT 1 row:** `{table:'items', values:{name:'a', qty:5}, confirm:true}` → `mode:'executed'`, `affectedRows:1`, `result[0].name === 'a'`. COUNT antes/depois prova `+1`.
   - **Preview NAO insere (defense-in-depth):** `{table:'items', values:{name:'a'}, confirm:false}` → `mode:'preview'`, `estimatedRows: 1`, COUNT antes === COUNT depois (== 0).
   - **RETURNING customizado:** `{table:'items', values:{name:'b'}, returning:['id', 'name'], confirm:true}` → `result[0]` tem apenas `id` e `name` (sem `qty`/`note`).
   - **DEFAULT VALUES (values vazio):** Criar tabela auxiliar `defaults_only (id serial PK, ts timestamptz DEFAULT now())` no `beforeAll`. `{table:'defaults_only', values:{}, confirm:true}` → SQL contem `DEFAULT VALUES`, `affectedRows:1`, COUNT muda.
   - **Warning NOT NULL ausente:** `{table:'items', values:{qty:5}, confirm:false}` → `mode:'preview'`, `warnings` inclui mensagem mencionando `'name'` (coluna NOT NULL sem default). COUNT idempotente.
   - **FK violation (executed):** Criar tabela `children (id serial PK, items_id int NOT NULL REFERENCES items(id))`. Inserir `items_id = 999` (FK invalida) → rejects com `McpError` `data.code: 'CONSTRAINT_VIOLATION'`, `pgCode: '23503'`.
   - **Tabela inexistente:** `{table:'no_such_table', values:{name:'x'}, confirm:true}` → rejects com `McpError` `data.code: 'TABLE_NOT_FOUND'` (via `assertTableExists`, antes do build).
5. Helper local `countT(table)` reutilizado dos testes E2E de E04 — fazer `query('SELECT count(*)::text FROM ${escapedRef}')` direto, sem framework.
6. Verificar que cobertura `src/tools/insert-row.ts` >= 85%.
7. Stop conditions: tests #2 (preview nao muta) e #5 (warning correto) sao defense-in-depth — falha em qualquer um e stop #1 ou #5 do spec.

**Acceptance:**
- [ ] `npm run typecheck && npm run lint` zero
- [ ] 7+ integration tests verde em `insert-row.test.ts`
- [ ] Cobertura `src/tools/insert-row.ts` >= 85%
- [ ] Em **TODOS** os casos de `confirm: false`, COUNT idempotente (stop #1 nao disparada)
- [ ] Warning de NOT NULL emitido corretamente quando coluna required ausente
- [ ] Tempo da suite < 30s

---

## Stop conditions herdadas (spec §6)
- **Stop #1** (preview muta): se "Happy path preview" inserir row, parar e revisar consumo de `withDryRun`
- **Stop #5** (warning vazio): se test "Warning NOT NULL" passar mas `warnings === []`, parar e revisar match de `findRequiredColumns`
- **Stop #6** (`assertTableExists` skipado): test "Tabela inexistente" deve retornar `TABLE_NOT_FOUND` (via `InvalidParams`), nao `42P01` (via `wrapDbError`)
