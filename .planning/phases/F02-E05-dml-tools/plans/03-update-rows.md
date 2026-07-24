# Plan 03 — `update_rows` tool

**Wave:** W2 (paralelo com P02/P04; depende de P01)
**Feature(s) cobertas:** FT14 (update_rows)
**Spec sections:** §2 entregavel 2; §3 schema Zod update_rows; §5 integration tests minimo 6; §6 stops #1/#3/#6; §7 prohibitions
**Decisoes aplicadas:** D49 (orchestration), D50 (where com null IS NULL), D54 (sem FK warnings em update), D56 (Zod strict + refine empty), D57 (MISSING_WHERE via ZodError), D58 (integration por tool)
**Dependencias:** P01 completo (`buildUpdateSql`); F02-E04 (`withDryRun`, `previewPlan`, `estimateAffected`)

## Required Context
- `.planning/phases/F02-E05-dml-tools/spec.md` — §3 schema update_rows, §5 ACs de update-rows.test.ts
- `.planning/phases/F02-E05-dml-tools/decisions.md` — D50, D54, D56, D57
- `src/db/dml-sql.ts` (`buildUpdateSql`)
- `src/db/dry-run.ts` (`withDryRun`)
- `src/db/preview.ts` (`previewPlan`, `estimateAffected`)
- `src/db/catalog.ts` (`assertTableExists`)
- `src/tools/insert-row.ts` (de P02 — pattern de orchestration espelhado)

---

## T03-1 — `update-rows.ts` tool + integration tests

**Files (2):** `src/tools/update-rows.ts` (new), `tests/integration/tools/update-rows.test.ts` (new)

**Actions (7):**
1. `src/tools/update-rows.ts`:
   - Zod schema `.strict()` com refines:
     ```ts
     const inputZod = z.object({
       table: z.string().min(1),
       schema: z.string().default('public'),
       set: z.record(z.unknown()).refine(o => Object.keys(o).length > 0, 'set must not be empty'),
       where: z.record(z.unknown()).refine(o => Object.keys(o).length > 0, 'where must not be empty'),
       confirm: z.boolean().default(false),
     }).strict();
     ```
   - Handler: parse → `assertTableExists` → `withDryRun({ confirm, build, preview, execute })`:
     - `build`: retorna `buildUpdateSql(schema, table, set, where)` mas exposto como `{ sql, params }`; manter `whereSql/whereParams` em closure para o preview
     - `preview`:
       ```ts
       const estimatedRows = await estimateAffected(schema, table, whereSql, whereParams);
       const plan = await previewPlan(builtSql, builtParams);
       return { estimatedRows, plan, warnings: [] }; // sem FK warnings em v1 (D54)
       ```
     - `execute`: `query(sql, params)` → `{ result: r.rows, affectedRows: r.rowCount ?? 0 }`
2. Description: cita dry-run obrigatorio, MISSING_WHERE/MISSING_SET protection, sem FK warnings em v1.
3. Setup integration test (`beforeAll`): `startPg('16')`; `CREATE TABLE public.users (id serial PK, name text, status text DEFAULT 'active')`. Pre-inserir 5 rows com diferentes status. `beforeEach`: `TRUNCATE` + re-inserir 5 rows (idempotente).
4. Test cases (6+):
   - **Happy path UPDATE 1 row:** `{table:'users', set:{name:'new'}, where:{id:1}, confirm:true}` → `mode:'executed'`, `affectedRows:1`. Verificar via `SELECT name FROM users WHERE id=1` = `'new'`.
   - **UPDATE N rows:** `{table:'users', set:{status:'archived'}, where:{status:'inactive'}, confirm:true}` (assume 3 inactive no setup) → `affectedRows:3`. Verificar COUNT(*) WHERE status='archived' === 3.
   - **Preview NAO altera:** `{table:'users', set:{name:'should_not'}, where:{id:1}, confirm:false}` → `mode:'preview'`, `estimatedRows:1`. `SELECT name FROM users WHERE id=1` continua valor original.
   - **Where vazio rejeitado:** `{table:'users', set:{name:'x'}, where:{}, confirm:true}` → rejects com `McpError` mensagem contendo `'where must not be empty'`, `data.code: 'INVALID_INPUT'` (via ZodError refine → catch global em server.ts).
   - **Set vazio rejeitado:** `{table:'users', set:{}, where:{id:1}, confirm:true}` → rejects com `'set must not be empty'`.
   - **FK violation:** Criar tabela `orders (id serial PK, user_id int NOT NULL REFERENCES users(id))`. Pre-inserir order com `user_id=1`. Tentar `update users set id=999 where id=1` → rejects com `CONSTRAINT_VIOLATION` `pgCode:'23503'`.
   - **Where com null (IS NULL):** Inserir row com `status=NULL`. `{table:'users', set:{status:'active'}, where:{status:null}, confirm:true}` → `affectedRows >= 1`. Prova D50.
5. Helper local `countByStatus(s)` para asserts.
6. Cobertura `src/tools/update-rows.ts` >= 85%.
7. Stop conditions: tests #3 (preview nao altera), #4 (where vazio) e #5 (set vazio) sao defense-in-depth.

**Acceptance:**
- [ ] `npm run typecheck && npm run lint` zero
- [ ] 6+ integration tests verde em `update-rows.test.ts`
- [ ] Cobertura `src/tools/update-rows.ts` >= 85%
- [ ] Em **TODOS** os casos de `confirm: false`, valores na tabela permanecem inalterados (stop #1 nao disparada)
- [ ] `MISSING_WHERE` e `MISSING_SET` ambos rejeitados pela camada Zod (stop #3 nao disparada)
- [ ] Tempo da suite < 30s

---

## Stop conditions herdadas (spec §6)
- **Stop #1** (preview muta): se "Preview NAO altera" detectar mudanca, parar
- **Stop #3** (`MISSING_WHERE` bypass): se test "Where vazio" passar com mutacao, parar imediatamente — significa que Zod refine nao esta lancando ou catch global esta swallowing
- **Stop #6** (`assertTableExists` skipado): test deve retornar `TABLE_NOT_FOUND` antes do Postgres ver `42P01` (caso edge — adicionar se necessario)
