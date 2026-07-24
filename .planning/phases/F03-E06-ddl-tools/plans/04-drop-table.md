# Plan 04 — `drop_table` tool

**Wave:** W2 (paralelo com P02/P03/P05/P06; depende de P01)
**Feature(s) cobertas:** FT18 (drop_table)
**Spec sections:** §2 entregavel 3; §3 schema Zod drop_table; §5 integration ≥6; §6 stops #3/#4; §7 prohibitions
**Decisoes aplicadas:** D63 (dependencies = FKs + views/MVs), D67 (IF EXISTS), D68, D69 (preview-nao-remove)
**Dependencias:** P01 (`buildDropTable` + `findDependentViews`); F02-E04 (`listAffectedDependencies`); F01-E02 (`assertTableExists`)

## Required Context
- `.planning/phases/F03-E06-ddl-tools/spec.md` — §3 schema drop_table, §5 ACs
- `.planning/phases/F03-E06-ddl-tools/decisions.md` — D63 (dependencies), D67 (if_exists)
- `src/db/ddl-sql.ts` (`buildDropTable`)
- `src/db/catalog.ts` (`assertTableExists`, `findDependentViews`)
- `src/db/preview.ts` (`listAffectedDependencies`)
- `src/db/dry-run.ts`
- `src/tools/delete-rows.ts` (pattern de FK warnings em preview — espelhar)

---

## T04-1 — `drop-table.ts` tool + integration tests

**Files (2):** `src/tools/drop-table.ts` (new), `tests/integration/tools/drop-table.test.ts` (new)

**Actions (7):**

1. `src/tools/drop-table.ts`:
   - Zod schema `.strict()` conforme spec §3 (table, schema?, cascade, if_exists, confirm)

2. Handler flow:
   ```ts
   const input = inputZod.parse(args);
   if (input.if_exists) {
     // Pular assertTableExists: se nao existir, DROP IF EXISTS e no-op
   } else {
     await assertTableExists(input.schema, input.table);
   }
   const built = buildDropTable({
     table: input.table,
     schema: input.schema,
     cascade: input.cascade,
     ifExists: input.if_exists,
   });
   return await withDryRun({
     confirm: input.confirm,
     build: () => ({ sql: built.sql, params: [] }),
     preview: async () => {
       const warnings: string[] = [];
       if (await tableExistsCheck(input.schema, input.table)) {
         // Coletar dependencies
         const tableOid = await getOid(input.schema, input.table);
         const [fkDeps, viewDeps] = await Promise.all([
           listAffectedDependencies(input.schema, input.table),
           findDependentViews(tableOid),
         ]);
         fkDeps.forEach((d) =>
           warnings.push(`FK from ${d.schema}.${d.table} via ${d.constraintName}`),
         );
         viewDeps.forEach((v) =>
           warnings.push(`${v.kind === 'view' ? 'View' : 'Materialized view'} ${v.schema}.${v.name} depends on this table`),
         );
         if ((fkDeps.length + viewDeps.length) > 0 && !input.cascade) {
           warnings.push('DROP will fail without cascade=true due to existing dependencies');
         }
       }
       return { estimatedRows: 0, warnings };
     },
     execute: async (sql) => {
       await query(sql, []);
       return { result: [], affectedRows: 0 };
     },
   });
   ```
   **Nota:** o `tableExistsCheck` e `getOid` podem ser helpers locais inline ou via `assertTableExists` (que ja retorna oid mas throws se nao existir). Para `if_exists:true` sem table, evitar throw — usar query direta.

3. **Alternativa de implementacao mais limpa:** se `if_exists=true`, fazer um lookup opcional do OID e retornar warnings vazias se nao existir.
   ```ts
   async function tryGetTableOid(schema: string, name: string): Promise<number | null> {
     const r = await query<{ oid: number }>(
       "SELECT c.oid::int AS oid FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = $1 AND c.relname = $2 AND c.relkind = 'r' LIMIT 1",
       [schema, name],
     );
     return r.rows[0]?.oid ?? null;
   }
   ```
   Handler usa esse helper para decidir se prossegue com `findDependentViews` ou nao.

4. Export tool com description: cita IF EXISTS, cascade behavior, warnings de dependencies.

5. Setup integration test (`beforeAll`): `startPg('16')`. `beforeEach` cria fresh:
   ```sql
   DROP TABLE IF EXISTS public.dependent_view_test CASCADE;
   DROP MATERIALIZED VIEW IF EXISTS public.dependent_mv_test;
   DROP VIEW IF EXISTS public.dependent_v_test;
   DROP TABLE IF EXISTS public.children_t, public.parents_t, public.standalone_t CASCADE;

   CREATE TABLE public.parents_t (id serial PRIMARY KEY);
   CREATE TABLE public.children_t (id serial PRIMARY KEY, parent_id int NOT NULL REFERENCES public.parents_t(id));
   CREATE TABLE public.standalone_t (id serial PRIMARY KEY, name text);
   CREATE TABLE public.with_view_t (id serial PRIMARY KEY, val text);
   CREATE VIEW public.dependent_v_test AS SELECT id, upper(val) AS upval FROM public.with_view_t;
   ```

6. Test cases (6+):
   - **Drop simples** — `{table:'standalone_t', confirm:true}` → execute; `tableExists('public','standalone_t') === false`.
   - **Preview NAO remove** — `{table:'standalone_t', confirm:false}` → mode 'preview'. `tableExists` ainda true.
   - **Drop com FK + cascade** — `{table:'parents_t', cascade:true, confirm:true}` → execute remove parents E children_t. Ambos `tableExists` false.
   - **Drop com FK sem cascade — erro execute** — `{table:'parents_t', cascade:false, confirm:true}` → rejects com CONSTRAINT_VIOLATION (`2BP01`) ou DEPENDENT_OBJECTS via `wrapDbError`. Verificar `data.code` (pode ser `DATABASE_ERROR` ou novo mapping — aceitar qualquer um, mas confirmar `pgCode: '2BP01'`).
   - **Preview com view dependente lista view** — `{table:'with_view_t', cascade:false, confirm:false}` → warnings contem mensagem mencionando `dependent_v_test`. Tambem deve conter aviso "DROP will fail without cascade".
   - **if_exists no-op** — `{table:'no_such_table_xyz', if_exists:true, confirm:true}` → execute sem erro (Postgres emite NOTICE).
   - **(Opcional 7+)** Preview com FK warning e cascade=true — sem o aviso "DROP will fail" (porque cascade=true cobre).

7. Cobertura `src/tools/drop-table.ts` >= 80%.

**Acceptance:**
- [ ] 6+ integration tests verde
- [ ] Cobertura `src/tools/drop-table.ts` >= 80%
- [ ] Em **TODOS** os casos de `confirm:false`, tableExists permanece true (stop #3)
- [ ] Preview lista FKs E views/MVs dependentes (stop #4 nao disparada)
- [ ] `if_exists:true` no-op funciona sem throw

---

## Stop conditions herdadas (spec §6)
- **Stop #3** (preview remove DDL): test #2 verifica `tableExists` true em preview
- **Stop #4** (drop_table nao mostra warning de dependencies): test #5 prova warning de view emitida
