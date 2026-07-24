# Plan 06 — `drop_index` tool

**Wave:** W2 (paralelo com P02/P03/P04/P05; depende de P01)
**Feature(s) cobertas:** FT20 (drop_index)
**Spec sections:** §2 entregavel 5; §3 schema Zod drop_index; §5 integration ≥4; §6 stops #3
**Decisoes aplicadas:** D66 (PK warning via findIndexDetails), D67 (IF EXISTS), D68, D69 (preview-nao-remove)
**Dependencias:** P01 (`buildDropIndex` + `findIndexDetails`); F02-E04 (`withDryRun`)

## Required Context
- `.planning/phases/F03-E06-ddl-tools/spec.md` — §3 schema drop_index, §5 ACs
- `.planning/phases/F03-E06-ddl-tools/decisions.md` — D66 (safety check)
- `src/db/ddl-sql.ts` (`buildDropIndex`)
- `src/db/catalog.ts` (`findIndexDetails`)
- `src/db/dry-run.ts`

---

## T06-1 — `drop-index.ts` tool + integration tests

**Files (2):** `src/tools/drop-index.ts` (new), `tests/integration/tools/drop-index.test.ts` (new)

**Actions (6):**

1. `src/tools/drop-index.ts`:
   - Zod `.strict()` conforme spec §3 (name, schema?, if_exists, confirm)

2. Handler flow:
   ```ts
   const input = inputZod.parse(args);
   const details = await findIndexDetails(input.schema, input.name);

   if (details === null && !input.if_exists) {
     throw new McpError(ErrorCode.InvalidParams, `Indice nao encontrado: ${input.schema}.${input.name}`, { code: 'INDEX_NOT_FOUND' });
   }

   const built = buildDropIndex({ name: input.name, schema: input.schema, ifExists: input.if_exists });

   return await withDryRun({
     confirm: input.confirm,
     build: () => ({ sql: built.sql, params: [] }),
     preview: async () => {
       const warnings: string[] = [];
       if (details !== null) {
         if (details.indisprimary) {
           warnings.push('Dropping a PRIMARY KEY index — Postgres will reject; drop the constraint instead via alter_table');
         } else if (details.indisunique) {
           warnings.push('This is a UNIQUE constraint index — dropping it may break referential integrity');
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
   **Nota:** introduz novo codigo semantico `INDEX_NOT_FOUND` (analogo a `TABLE_NOT_FOUND` de F01-E02). Sem adicao a `wrapDbError` — lancado direto pelo handler (caminho 404-cedo).

3. Export tool com description: cita PK warning, if_exists, Postgres rejeita drop de PK index em execute.

4. Setup integration test (`beforeAll`): `startPg('16')`. `beforeEach`:
   ```sql
   DROP TABLE IF EXISTS public.idx_drop_target CASCADE;
   CREATE TABLE public.idx_drop_target (id serial PRIMARY KEY, name text, email text UNIQUE);
   CREATE INDEX idx_idx_drop_target_name ON public.idx_drop_target (name);
   ```
   (table cria automaticamente `idx_drop_target_pkey` PK index + `idx_drop_target_email_key` UNIQUE index; mais `idx_idx_drop_target_name` regular.)

5. Helper local `indexExists` reutilizado de P05 pattern.

6. Test cases (4+):
   - **Drop normal** — `{name:'idx_idx_drop_target_name', confirm:true}` → execute. `indexExists` false.
   - **Preview NAO remove** — `{name:'idx_idx_drop_target_name', confirm:false}` → mode 'preview', no warnings (indice regular). `indexExists` ainda true.
   - **if_exists no-op** — `{name:'no_such_idx_xyz', if_exists:true, confirm:true}` → execute sem erro.
   - **Drop PK warning + erro execute** — duas chamadas:
     - `{name:'idx_drop_target_pkey', confirm:false}` → mode 'preview', warnings contem "Dropping a PRIMARY KEY"
     - `{name:'idx_drop_target_pkey', confirm:true}` → rejects (Postgres com `2BP01` `dependent_objects_still_exist` via wrapDbError).
   - **(Opcional 5+)** Drop UNIQUE constraint warning — `{name:'idx_drop_target_email_key', confirm:false}` → warning sobre UNIQUE.
   - **(Opcional 6+)** Indice inexistente sem if_exists — `{name:'no_such_xyz', confirm:true}` → rejects com `INDEX_NOT_FOUND`.

**Acceptance:**
- [ ] 4+ integration tests verde
- [ ] Cobertura `src/tools/drop-index.ts` >= 80%
- [ ] PK warning emitida em preview
- [ ] Postgres rejeita execute de drop PK (verificar `pgCode: '2BP01'` ou similar via `wrapDbError`)
- [ ] `if_exists:true` no-op sem throw
- [ ] Em **TODOS** os casos de `confirm:false`, `indexExists` permanece true (stop #3)

---

## Stop conditions herdadas (spec §6)
- **Stop #3** (preview remove indice): test #2 prova `indexExists` true em preview

## Notas para wrapDbError
- Pode ser necessario adicionar `2BP01 → CONSTRAINT_VIOLATION` em `src/db/errors.ts` se nao estiver mapeado. Verificar antes da execucao via `grep "2BP01" src/db/errors.ts`. Se ausente, adicionar como mini-modificacao em T06-1 (3 arquivos no maximo).
