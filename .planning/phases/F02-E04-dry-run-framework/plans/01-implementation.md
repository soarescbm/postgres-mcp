# Plan 01 — Implementation: identifier + dry-run + preview helpers

**Wave:** W1 (sequencial)
**Feature(s) cobertas:** FT11 (withDryRun) + FT12 (preview helpers) — codigo + unit tests + integration tests dos helpers
**Spec sections:** §3 entidades; §4 estrutura; §5 unit tests + integration de helpers; §6 stops 2-6; §7 prohibitions
**Decisoes aplicadas:** D39 (4-closures API), D40 (preview/execute separados), D41 (sem transacao implicita), D42 (escapeIdent em preview), D43 (pg_catalog para FK lookup), D44 (discriminated union), D45 (escapeIdent rules), D47 (rejeita EXPLAIN duplo)
**Dependencias:** F01 completo (server, pool, query, errors, log, helpers)
**Saidas que P02 consome:** `withDryRun`, `previewPlan`, `estimateAffected`, `listAffectedDependencies`, `escapeIdent`

## Required Context
- `.planning/phases/F02-E04-dry-run-framework/spec.md` — §3, §4, §5, §7
- `.planning/phases/F02-E04-dry-run-framework/decisions.md` — D39-D45, D47, D48
- `src/db/query.ts` (helper `query()` reusado em preview.ts)
- `src/db/catalog.ts` (padrao de queries pg_catalog herdado)
- `tests/helpers/postgres.ts` (Testcontainers helper)

---

## T01-1 — `escapeIdent` + unit tests

**Files (2):** `src/db/identifier.ts` (new), `tests/unit/identifier.test.ts` (new)

**Actions (4):**
1. `src/db/identifier.ts`: `export function escapeIdent(s: string): string` — valida input (string nao-vazia, sem `\0` byte); retorna `'"' + s.replace(/"/g, '""') + '"'`. Em invalid input, throw `new Error('Invalid identifier')`
2. Optional: export `escapeQualifiedRef(schema: string, table: string): string` = `escapeIdent(schema) + '.' + escapeIdent(table)` (DRY helper para callers)
3. Unit tests: (a) `escapeIdent('users')` -> `'"users"'`; (b) `escapeIdent('user"s')` -> `'"user""s"'`; (c) `escapeIdent('')` throws; (d) `escapeIdent('foo\0bar')` throws; (e) `escapeIdent('USER_TABLE')` -> `'"USER_TABLE"'` (case preservation); (f) `escapeQualifiedRef('public', 'users')` -> `'"public"."users"'`
4. Cobertura `src/db/identifier.ts` 100% (trivial; baixa tolerancia)

**Acceptance:**
- [ ] `npm run typecheck && npm run lint` zero
- [ ] 6+ unit tests verde
- [ ] Cobertura 100% identifier.ts

---

## T01-2 — `withDryRun` + types + unit tests

**Files (2):** `src/db/dry-run.ts` (new), `tests/unit/dry-run.test.ts` (new)

**Actions (5):**
1. `src/db/dry-run.ts` export types:
   ```ts
   export type DryRunResult<T> =
     | { mode: 'preview'; sql: string; estimatedRows: number; plan?: object; warnings: string[] }
     | { mode: 'executed'; sql: string; affectedRows: number; durationMs: number; result?: T };
   
   export type DryRunArgs<T> = {
     confirm: boolean;
     build: () => { sql: string; params: ReadonlyArray<unknown> };
     preview: (built: { sql: string; params: ReadonlyArray<unknown> }) => Promise<{
       estimatedRows: number;
       plan?: object;
       warnings?: string[];
     }>;
     execute: (sql: string, params: ReadonlyArray<unknown>) => Promise<{
       result?: T;
       affectedRows: number;
     }>;
   };
   ```
2. `export async function withDryRun<T>(args: DryRunArgs<T>): Promise<DryRunResult<T>>`:
   - Chama `args.build()` UMA VEZ -> `{sql, params}`
   - Se `!args.confirm`: chama `args.preview({sql, params})`; retorna `{mode:'preview', sql, estimatedRows, plan, warnings: warnings ?? []}`
   - Se `args.confirm`: marca `start = Date.now()`, chama `args.execute(sql, params)` -> `{result, affectedRows}`; retorna `{mode:'executed', sql, affectedRows, durationMs: Date.now()-start, result}`
   - **Garantia invariante** (testada): `execute` NUNCA e chamado quando `confirm: false`
3. Unit tests (mocked): (a) mock `execute` para spy; chamar com `confirm:false`; verificar `execute` nao foi chamado e preview foi chamado; (b) chamar com `confirm:true`; verificar `execute` chamado e preview NAO foi chamado; (c) `result.mode` correto em ambos; (d) `durationMs` populado e >=0 em executed; (e) erro de execute propaga (rejects); (f) erro de preview propaga (rejects)
4. Edge case test: `build()` chamado exatamente uma vez (mock + spy count)
5. Cobertura `src/db/dry-run.ts` >=90%

**Acceptance:**
- [ ] 6+ unit tests verde
- [ ] **Invariante "no execute em preview"** comprovada por spy
- [ ] Cobertura dry-run.ts >=90%

---

## T01-3 — `preview.ts` (3 helpers) + integration tests

**Files (2):** `src/db/preview.ts` (new), `tests/integration/db/preview.test.ts` (new)

**Actions (6):**
1. `previewPlan(sql: string, params: ReadonlyArray<unknown>): Promise<object>` — guard: se `sql.trim().match(/^explain\b/i)` -> throw (D47); wrap: `EXPLAIN (FORMAT JSON) ${sql}`; chama `query()`; retorna `result.rows[0]!.<column>` (primeira coluna do unico row contem o array JSON; column name varia mas e `QUERY PLAN`). Use `Object.values(row)[0]` para acessar
2. `estimateAffected(schema: string, table: string, where: string, params: ReadonlyArray<unknown>): Promise<number>` — usa `escapeQualifiedRef(schema, table)`; SQL: `SELECT count(*)::bigint AS count FROM <ref>${where ? ' WHERE '+where : ''}`; retorna `Number(result.rows[0]!.count)`
3. `listAffectedDependencies(schema: string, table: string): Promise<Array<{ schema: string; table: string; constraintName: string }>>` — query: `SELECT n.nspname AS schema, c.relname AS table, con.conname AS constraint_name FROM pg_catalog.pg_constraint con JOIN pg_catalog.pg_class c ON c.oid = con.conrelid JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE con.confrelid = (SELECT c2.oid FROM pg_catalog.pg_class c2 JOIN pg_catalog.pg_namespace n2 ON n2.oid = c2.relnamespace WHERE n2.nspname = $1 AND c2.relname = $2) AND con.contype = 'f' ORDER BY n.nspname, c.relname`
4. Integration test setup: startPg('16'); criar tabelas `public.parents (id PK)`, `public.children (parent_id REFERENCES parents)`, popular com 5 rows em parents e 3 children referenciando parent_id=1
5. Test cases (3+ por helper):
   - **previewPlan**: (a) `SELECT * FROM parents` retorna objeto com chave `Plan`; (b) `SELECT pg_sleep(10)` retorna plan sem executar (mede tempo <100ms); (c) chamar com `EXPLAIN SELECT 1` lanca erro
   - **estimateAffected**: (a) `'parents'` sem WHERE -> 5; (b) `'parents'` com `'id = $1'` params `[1]` -> 1; (c) `'parents'` com `'id > $1'` params `[100]` -> 0; (d) tabela inexistente -> erro (wrapDbError TABLE_NOT_FOUND ou DATABASE_ERROR — qualquer dos dois aceitavel)
   - **listAffectedDependencies**: (a) `'public', 'parents'` retorna array com 1 entry pra `children`; (b) `'public', 'children'` retorna `[]` (ninguem aponta para children); (c) schema inexistente -> `[]`
6. Cobertura `src/db/preview.ts` >=85%

**Acceptance:**
- [ ] Integration tests verde contra Postgres real
- [ ] Cobertura preview.ts >=85%
- [ ] `previewPlan` para SELECT pg_sleep(10) retorna em <100ms (NAO executa)

---

## Stop conditions herdadas (spec §6)
- Stop #2: previewPlan retorna shape inesperado -> abrir EXPLAIN format do Postgres 16; documentar variacao por versao no F04
- Stop #3: estimateAffected retorna string -> verificar `setTypeParser(20, Number)` ativo em pool.ts (deve estar de F01-E01)
- Stop #5: listAffectedDependencies erra FK -> revisar JOIN entre pg_constraint e pg_class
