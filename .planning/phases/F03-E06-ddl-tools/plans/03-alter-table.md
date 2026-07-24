# Plan 03 — `alter_table` tool

**Wave:** W2 (paralelo com P02/P04/P05/P06; depende de P01)
**Feature(s) cobertas:** FT17 (alter_table)
**Spec sections:** §2 entregavel 2; §3 schema Zod discriminatedUnion; §5 integration ≥8; §6 stops #3/#5; §7 prohibitions
**Decisoes aplicadas:** D60 (type regex via buildAlterTable.add_column), D61 (default raw), D64 (discriminatedUnion), D68 (Zod boolean), D69 (preview-nao-altera)
**Dependencias:** P01 (`buildAlterTable`); F02-E04 (`withDryRun`)

## Required Context
- `.planning/phases/F03-E06-ddl-tools/spec.md` — §3 schema alter_table (5 actions), §5 ACs
- `.planning/phases/F03-E06-ddl-tools/decisions.md` — D60, D61, D64
- `src/db/ddl-sql.ts` (`buildAlterTable`)
- `src/db/catalog.ts` (`assertTableExists`)
- `src/db/dry-run.ts`
- `src/tools/insert-row.ts` (pattern de orchestration)

---

## T03-1 — `alter-table.ts` tool + integration tests

**Files (2):** `src/tools/alter-table.ts` (new), `tests/integration/tools/alter-table.test.ts` (new)

**Actions (7):**

1. `src/tools/alter-table.ts`:
   - Zod `.strict()` outer + `z.discriminatedUnion('type', [5 variants])` para `action`
   - Cada variant `.strict()` com `type: z.literal(...)`
   - Validacoes especificas via Zod (e.g., `data_type` de `add_column` e string nao-vazia; `column` em todas)

2. Handler flow:
   ```ts
   const input = inputZod.parse(args);
   await assertTableExists(input.schema, input.table);
   const built = buildAlterTable({ table: input.table, schema: input.schema, action: input.action });
   return await withDryRun({
     confirm: input.confirm,
     build: () => ({ sql: built.sql, params: [] }),
     preview: async () => {
       const warnings: string[] = [];
       // Para drop_column com cascade, listar FKs afetadas (D54 — sem listAffected especifico-por-coluna em v1)
       if (input.action.type === 'drop_column' && input.action.cascade) {
         const deps = await listAffectedDependencies(input.schema, input.table);
         deps.forEach((d) =>
           warnings.push(
             `FK from ${d.schema}.${d.table} via ${d.constraintName} (may be affected by CASCADE)`,
           ),
         );
       }
       return { estimatedRows: 0, warnings };
     },
     execute: async (sql) => {
       await query(sql, []);
       return { result: [], affectedRows: 0 };
     },
   });
   ```

3. Export `tool` com description listando as 5 actions e comportamento de cascade.

4. Setup integration test (`beforeAll`): `startPg('16')`; tabela de teste com schema flexivel:
   ```sql
   CREATE TABLE public.alterable (id serial PRIMARY KEY, name text NOT NULL, status text DEFAULT 'active');
   CREATE TABLE public.alterable_children (id serial PK, parent_id int NOT NULL REFERENCES alterable(id));
   ```
   `beforeEach`: drop + re-create para garantir estado limpo.

5. Helper local: `describeColumn(table, col)` consultando `pg_attribute` (ou usar a tool `describe_table` programaticamente):
   ```ts
   async function getColumn(table: string, col: string): Promise<{ type: string; nullable: boolean; default: string | null } | null> {
     const r = await query<...>("SELECT format_type(a.atttypid, a.atttypmod) AS type, NOT a.attnotnull AS nullable, pg_get_expr(d.adbin, d.adrelid) AS default FROM pg_attribute a LEFT JOIN pg_attrdef d ON ... WHERE attrelid = $1::regclass AND attname = $2 AND attnum > 0 LIMIT 1", [`public.${table}`, col]);
     return r.rows[0] ?? null;
   }
   ```

6. Test cases (8+):
   - **add_column simples** — `{table:'alterable', action:{type:'add_column', column:'extra', data_type:'text'}, confirm:true}` → execute. `getColumn('alterable','extra')` retorna `{type:'text', nullable:true, default:null}`.
   - **add_column com default** — `{action:{type:'add_column', column:'count', data_type:'integer', nullable:false, default:'0'}}` → `{type:'integer', nullable:false, default:'0'}`.
   - **drop_column** — `{action:{type:'drop_column', column:'status'}, confirm:true}` → `getColumn('alterable','status')` retorna null.
   - **drop_column cascade lista FKs (preview)** — `{action:{type:'drop_column', column:'id', cascade:true}, confirm:false}` → mode 'preview', warnings contem mensagem mencionando `alterable_children` (via `listAffectedDependencies`).
   - **rename_column** — `{action:{type:'rename_column', from:'name', to:'full_name'}, confirm:true}` → `getColumn('alterable','full_name')` definido, `getColumn('alterable','name')` null.
   - **set_default com valor** — `{action:{type:'set_default', column:'status', default:"'archived'"}, confirm:true}` → `getColumn` default = `'archived'`.
   - **set_default sem valor (DROP)** — `{action:{type:'set_default', column:'status'}, confirm:true}` → `getColumn` default = null.
   - **set_nullable: false → true** — Inicialmente `name NOT NULL`. `{action:{type:'set_nullable', column:'name', nullable:true}, confirm:true}` → `getColumn` nullable = true.
   - **Preview NAO altera (defense-in-depth)** — qualquer action com `confirm:false` mantem schema inalterado. Snapshot antes/depois identico.

7. Cobertura `src/tools/alter-table.ts` >= 80%.

**Acceptance:**
- [ ] 8+ integration tests verde
- [ ] Cobertura `src/tools/alter-table.ts` >= 80%
- [ ] Preview NAO altera o schema em **nenhum** dos cenarios (snapshot antes/depois identico)
- [ ] drop_column cascade lista FKs corretamente em warnings

---

## Stop conditions herdadas (spec §6)
- **Stop #3** (preview altera DDL): cada test com `confirm:false` verifica snapshot inalterado
- **Stop #5** (discriminatedUnion aceita invalido): Zod rejeita action `{type:'bogus'}` automaticamente — se test passar, parar
