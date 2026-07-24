# Plan 02 — `create_table` tool

**Wave:** W2 (paralelo com P03-P06; depende de P01)
**Feature(s) cobertas:** FT16 (create_table)
**Spec sections:** §2 entregavel 1; §3 schema Zod create_table; §5 integration ≥6; §6 stops #1/#3/#7; §7 prohibitions
**Decisoes aplicadas:** D60 (type regex), D61 (default raw), D62 (on_delete enum), D67 (IF NOT EXISTS), D68 (Zod boolean), D69 (preview-nao-cria)
**Dependencias:** P01 (`buildCreateTable`); F02-E04 (`withDryRun`, `previewPlan`)

## Required Context
- `.planning/phases/F03-E06-ddl-tools/spec.md` — §3 schema create_table, §5 ACs
- `.planning/phases/F03-E06-ddl-tools/decisions.md` — D60, D61, D62, D67
- `src/db/ddl-sql.ts` (`buildCreateTable`)
- `src/db/dry-run.ts` (`withDryRun`)
- `src/db/preview.ts` (`previewPlan`)
- `src/tools/insert-row.ts` (de F02-E05 — pattern de orchestration espelhar; especialmente o handler flow com Zod parse + withDryRun)

---

## T02-1 — `create-table.ts` tool + integration tests

**Files (2):** `src/tools/create-table.ts` (new), `tests/integration/tools/create-table.test.ts` (new)

**Actions (7):**

1. `src/tools/create-table.ts`:
   - Zod schema completo conforme spec §3 (com `columnZod` interno + estructura outer)
   - `.strict()` em ambos os niveis
   - `columns: z.array(columnZod).min(1)` — pelo menos 1 coluna

2. Handler flow:
   ```ts
   const input = inputZod.parse(args);
   // Sem assertTableExists — vamos criar a tabela
   const built = buildCreateTable({
     name: input.name,
     schema: input.schema,
     columns: input.columns,
     ifNotExists: input.if_not_exists,
   });
   return await withDryRun({
     confirm: input.confirm,
     build: () => ({ sql: built.sql, params: [] }),
     preview: async ({ sql, params }) => {
       // EXPLAIN em CREATE TABLE nao funciona — pular previewPlan
       return { estimatedRows: 0, warnings: [] };
     },
     execute: async (sql, params) => {
       await query(sql, params);
       return { result: [], affectedRows: 0 };
     },
   });
   ```
   **Nota:** `previewPlan` (EXPLAIN) NAO funciona em CREATE TABLE (DDL). Preview retorna so o SQL renderizado + estimatedRows: 0. Caller usa o `sql` no `DryRunResult` para inspecao.

3. Export `tool` via `defineTool({ name: 'create_table', description, inputSchema, handler })`. Description detalhada citando dry-run, suporte a PK/FK/UNIQUE inline, IF NOT EXISTS, tipos suportados.

4. Setup integration test (`beforeAll`): `startPg('16')`; criar table de referencia para FK tests: `CREATE TABLE public.parents (id serial PRIMARY KEY)`.
   `afterAll`: `closePool` + `pg.stop`.
   `beforeEach`: drop tabelas criadas pelos tests (para idempotencia).

5. Helper local:
   ```ts
   async function tableExists(schema: string, name: string): Promise<boolean> {
     const r = await query<{ count: string }>(
       "SELECT count(*)::text AS count FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = $1 AND c.relname = $2 AND c.relkind = 'r'",
       [schema, name],
     );
     return Number(r.rows[0]!.count) > 0;
   }
   ```

6. Test cases (6+):
   - **Happy path: tabela simples** — `{name:'simple_t', columns:[{name:'id', type:'serial', primary_key:true},{name:'name',type:'text',nullable:false}], confirm:true}` → mode 'executed'. `tableExists('public','simple_t') === true`. Cleanup no afterEach.
   - **Preview NAO cria (defense-in-depth, Stop #3)** — `{name:'preview_t', columns:[{name:'id',type:'integer'}], confirm:false}` → mode 'preview', SQL renderizado contem `CREATE TABLE "public"."preview_t"`. `tableExists` retorna false.
   - **PK composta** — `{name:'composite_pk_t', columns:[{name:'a',type:'integer',primary_key:true},{name:'b',type:'integer',primary_key:true}], confirm:true}` → SQL contem `PRIMARY KEY ("a", "b")`. Verificar via `describe_table` ou `pg_constraint`.
   - **FK CASCADE** — `{name:'children_t', columns:[{name:'id',type:'serial',primary_key:true},{name:'parent_id',type:'integer',references:{table:'parents',column:'id',on_delete:'CASCADE'}}], confirm:true}` → execute. Verificar via `pg_constraint contype = 'f'` que existe FK e on_delete = `c`.
   - **IF NOT EXISTS no-op** — Criar tabela 1x; chamar de novo com `if_not_exists:true` → execute sem erro (Postgres emite NOTICE mas nao falha).
   - **Tipos comuns** — `{columns: [text, integer, numeric(10,2), timestamptz, jsonb, boolean]}`. Apos create, `describe_table` confirma cada tipo.
   - **(Opcional 7+)** Tipo invalido — `{columns:[{name:'x', type:'text; DROP TABLE'}]}` → rejects com `Invalid column type` (do `validateColumnType` em `buildCreateTable`).

7. Cobertura `src/tools/create-table.ts` >= 80%.

**Acceptance:**
- [ ] `npm run typecheck && npm run lint` zero
- [ ] 6+ integration tests verde
- [ ] Cobertura `src/tools/create-table.ts` >= 80%
- [ ] Em **TODOS** os casos de `confirm: false`, `tableExists` retorna false (stop #3)
- [ ] Em todos os casos de `confirm: true` com sucesso, `tableExists` retorna true e `describe_table` confirma columns
- [ ] Tempo da suite < 30s

---

## Stop conditions herdadas (spec §6)
- **Stop #1** (type injection): test do tipo invalido prova validateColumnType throw
- **Stop #3** (preview cria DDL): test #2 confirma `tableExists` false em preview
- **Stop #7** (ordem de columns): test "tipos comuns" verifica ordem preservada via `describe_table` (positions 1, 2, 3...)
