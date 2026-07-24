# Plan 05 — `create_index` tool

**Wave:** W2 (paralelo com P02/P03/P04/P06; depende de P01)
**Feature(s) cobertas:** FT19 (create_index)
**Spec sections:** §2 entregavel 4; §3 schema Zod create_index; §5 integration ≥5; §6 stops #3
**Decisoes aplicadas:** D65 (auto-name), D68, D69 (preview-nao-cria)
**Dependencias:** P01 (`buildCreateIndex`); F02-E04 (`withDryRun`); F01-E02 (`assertTableExists`)

## Required Context
- `.planning/phases/F03-E06-ddl-tools/spec.md` — §3 schema create_index, §5 ACs
- `.planning/phases/F03-E06-ddl-tools/decisions.md` — D65 (auto-naming)
- `src/db/ddl-sql.ts` (`buildCreateIndex`)
- `src/db/catalog.ts` (`assertTableExists`)
- `src/db/dry-run.ts`
- `src/tools/create-table.ts` (de P02 — pattern espelhado)

---

## T05-1 — `create-index.ts` tool + integration tests

**Files (2):** `src/tools/create-index.ts` (new), `tests/integration/tools/create-index.test.ts` (new)

**Actions (6):**

1. `src/tools/create-index.ts`:
   - Zod `.strict()` conforme spec §3
   - `method: z.enum(['btree']).default('btree')` — so btree em v1
   - `columns: z.array(z.string().min(1)).min(1)`
   - `name: z.string().min(1).optional()` (auto se ausente)

2. Handler flow:
   ```ts
   const input = inputZod.parse(args);
   await assertTableExists(input.schema, input.table);
   const built = buildCreateIndex({
     table: input.table,
     schema: input.schema,
     columns: input.columns,
     unique: input.unique,
     name: input.name,
     method: input.method,
   });
   return await withDryRun({
     confirm: input.confirm,
     build: () => ({ sql: built.sql, params: [] }),
     preview: async () => ({ estimatedRows: 0, warnings: [] }),
     execute: async (sql) => {
       await query(sql, []);
       return { result: [], affectedRows: 0 };
     },
   });
   ```

3. Export tool com description: cita auto-name, suporte a unique/composto, so btree em v1.

4. Setup integration test (`beforeAll`): `startPg('16')`. `beforeEach`:
   ```sql
   DROP TABLE IF EXISTS public.idx_target CASCADE;
   CREATE TABLE public.idx_target (id serial PRIMARY KEY, name text, email text, category text);
   ```

5. Helper local:
   ```ts
   async function indexExists(schema: string, name: string): Promise<boolean> {
     const r = await query<{ count: string }>(
       "SELECT count(*)::text AS count FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = $1 AND c.relname = $2 AND c.relkind = 'i'",
       [schema, name],
     );
     return Number(r.rows[0]!.count) > 0;
   }
   ```

6. Test cases (5+):
   - **Index simples** — `{table:'idx_target', columns:['name'], confirm:true}` → execute. `indexExists('public', 'idx_idx_target_name')` true (auto-name).
   - **Preview NAO cria** — `{table:'idx_target', columns:['email'], confirm:false}` → mode 'preview'. `indexExists` false.
   - **UNIQUE** — `{table:'idx_target', columns:['email'], unique:true, name:'uniq_email', confirm:true}` → execute. Verificar `indisunique = true` via `pg_index`.
   - **Composto** — `{table:'idx_target', columns:['category', 'name'], name:'composite_idx', confirm:true}` → execute. Verificar ordem das colunas via `pg_get_indexdef('composite_idx'::regclass)`.
   - **Auto-name preservado** — `{table:'idx_target', columns:['email','category'], confirm:true}` → executa com nome `idx_idx_target_email_category`. `indexExists` true.
   - **(Opcional 6+)** Tabela inexistente — `{table:'no_such', columns:['x']}` → rejects com `TABLE_NOT_FOUND` (via assertTableExists).

**Acceptance:**
- [ ] 5+ integration tests verde
- [ ] Cobertura `src/tools/create-index.ts` >= 80%
- [ ] Em todos os casos de `confirm:false`, `indexExists` retorna false (stop #3)
- [ ] Auto-name sanitizado e funcional

---

## Stop conditions herdadas (spec §6)
- **Stop #3** (preview cria indice): test #2 prova `indexExists` false em preview
