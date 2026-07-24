# Plan 04 — `delete_rows` tool

**Wave:** W2 (paralelo com P02/P03; depende de P01)
**Feature(s) cobertas:** FT15 (delete_rows)
**Spec sections:** §2 entregavel 3; §3 schema Zod delete_rows; §5 integration tests minimo 7; §6 stops #1/#3; §7 prohibitions
**Decisoes aplicadas:** D49 (orchestration), D50 (where com null IS NULL), D53 (FK warnings via listAffectedDependencies), D56 (Zod strict + refine empty), D58 (integration por tool)
**Dependencias:** P01 completo (`buildDeleteSql`); F02-E04 (`withDryRun`, `previewPlan`, `estimateAffected`, `listAffectedDependencies`)

## Required Context
- `.planning/phases/F02-E05-dml-tools/spec.md` — §3 schema delete_rows, §5 ACs de delete-rows.test.ts
- `.planning/phases/F02-E05-dml-tools/decisions.md` — D50, D53, D56
- `src/db/dml-sql.ts` (`buildDeleteSql`)
- `src/db/dry-run.ts` (`withDryRun`)
- `src/db/preview.ts` (`previewPlan`, `estimateAffected`, `listAffectedDependencies`)
- `src/db/catalog.ts` (`assertTableExists`)
- `src/tools/update-rows.ts` (de P03 — pattern espelhado, sem `set`)

---

## T04-1 — `delete-rows.ts` tool + integration tests

**Files (2):** `src/tools/delete-rows.ts` (new), `tests/integration/tools/delete-rows.test.ts` (new)

**Actions (7):**
1. `src/tools/delete-rows.ts`:
   - Zod schema `.strict()` com refine:
     ```ts
     const inputZod = z.object({
       table: z.string().min(1),
       schema: z.string().default('public'),
       where: z.record(z.unknown()).refine(o => Object.keys(o).length > 0, 'where must not be empty'),
       confirm: z.boolean().default(false),
     }).strict();
     ```
   - Handler: parse → `assertTableExists` → `withDryRun({ confirm, build, preview, execute })`:
     - `build`: retorna `buildDeleteSql(schema, table, where)` (whereSql/whereParams em closure)
     - `preview`:
       ```ts
       const estimatedRows = await estimateAffected(schema, table, whereSql, whereParams);
       const plan = await previewPlan(builtSql, builtParams);
       const deps = await listAffectedDependencies(schema, table);
       const warnings = deps.map(d => `Other table references this: ${d.schema}.${d.table} via ${d.constraintName}`);
       return { estimatedRows, plan, warnings };
       ```
     - `execute`: `query(sql, params)` → `{ result: r.rows, affectedRows: r.rowCount ?? 0 }`
2. Description: cita dry-run obrigatorio, FK warnings em preview, MISSING_WHERE protection.
3. Setup integration test (`beforeAll`): `startPg('16')`. Criar:
   - `public.parents (id serial PK)` com 5 rows
   - `public.children (id serial PK, parent_id int NOT NULL REFERENCES parents(id) ON DELETE CASCADE)` com 3 rows referenciando parent_ids [1,1,2]
   - `public.restrict_refs (id serial PK, parent_id int NOT NULL REFERENCES parents(id) ON DELETE RESTRICT)` com 1 row referenciando parent_id=3
   - `public.orphan_table (id serial PK, name text)` com 4 rows (sem FK incoming)
   - `beforeEach`: TRUNCATE + reseed (idempotente)
4. Test cases (7+):
   - **Happy path DELETE 1 row (sem FK):** `{table:'orphan_table', where:{id:1}, confirm:true}` → `affectedRows:1`. COUNT antes/depois prova `-1`.
   - **DELETE N rows:** `{table:'orphan_table', where:{name:'a'}, confirm:true}` (pre-inserir 2 com `name='a'`) → `affectedRows:2`.
   - **Preview NAO remove:** `{table:'orphan_table', where:{id:1}, confirm:false}` → `mode:'preview'`, `estimatedRows:1`. COUNT antes === COUNT depois.
   - **Where vazio rejeitado:** `{table:'orphan_table', where:{}, confirm:true}` → rejects com `'where must not be empty'`, `data.code: 'INVALID_INPUT'`.
   - **FK warnings em preview:** `{table:'parents', where:{id:1}, confirm:false}` → `mode:'preview'`, `warnings` contem mensagens mencionando `'children'` e `'restrict_refs'` (2 FKs apontando para parents). Prova D53.
   - **CASCADE visivel:** `{table:'parents', where:{id:1}, confirm:true}` → `affectedRows:1` (apenas o parent direto), mas `SELECT count(*) FROM children WHERE parent_id=1` retorna 0 (CASCADE removeu 2 filhos). Verificar tanto count parents quanto count children.
   - **FK RESTRICT violation:** `{table:'parents', where:{id:3}, confirm:true}` → rejects com `CONSTRAINT_VIOLATION` `pgCode:'23503'` (restrict_refs aponta para id=3).
5. Helper local `countTable(name)` para asserts.
6. Cobertura `src/tools/delete-rows.ts` >= 85%.
7. Stop conditions: tests #3 (preview nao remove) e #4 (where vazio) sao defense-in-depth.

**Acceptance:**
- [ ] `npm run typecheck && npm run lint` zero
- [ ] 7+ integration tests verde em `delete-rows.test.ts`
- [ ] Cobertura `src/tools/delete-rows.ts` >= 85%
- [ ] Em **TODOS** os casos de `confirm: false`, COUNT idempotente
- [ ] FK warnings emitidas em preview de tabela com FK incoming
- [ ] CASCADE behavior visivel via COUNT em tabela filha
- [ ] Tempo da suite < 30s

---

## Stop conditions herdadas (spec §6)
- **Stop #1** (preview muta): se "Preview NAO remove" detectar delecao, parar
- **Stop #3** (`MISSING_WHERE` bypass): se where vazio chegar ao Postgres, parar (mass-delete e R-01 do PRD)
- **Defesa em profundidade:** FK warnings devem aparecer SEM consultar `confdeltype` (escopo v1 limitado conforme D53)
