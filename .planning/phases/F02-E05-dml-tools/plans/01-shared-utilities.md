# Plan 01 — Shared utilities: `findRequiredColumns` + `dml-sql.ts` builders

**Wave:** W1 (sequencial)
**Feature(s) cobertas:** Pre-requisitos transversais para FT13/FT14/FT15
**Spec sections:** §3 entidades (findRequiredColumns, buildInsertSql, buildUpdateSql, buildDeleteSql, buildWhereClause); §4 estrutura; §5 unit tests minimo 20 casos; §6 stops 2/4/5/7; §7 prohibitions
**Decisoes aplicadas:** D49 (dml-sql.ts centralizado), D50 (where com null IS NULL), D52 (findRequiredColumns), D58 (unit tests puros)
**Dependencias:** F02-E04 verificado (`escapeIdent`, `escapeQualifiedRef` disponiveis em `src/db/identifier.ts`); F01-E02 (`catalog.ts` com `assertTableExists` + tipos `Column`)
**Saidas que P02/P03/P04 consomem:** `buildInsertSql`, `buildUpdateSql`, `buildDeleteSql`, `findRequiredColumns`

## Required Context
- `.planning/phases/F02-E05-dml-tools/spec.md` — §3 entidades, §5 unit tests, §6 stop #2/#4
- `.planning/phases/F02-E05-dml-tools/decisions.md` — D49, D50, D52, D58
- `src/db/identifier.ts` (`escapeIdent`, `escapeQualifiedRef`)
- `src/db/catalog.ts` (padrao de queries pg_catalog + tipo `Column`)
- `tests/unit/catalog.test.ts` (padrao de unit tests existente)

---

## T01-1 — `findRequiredColumns` em `catalog.ts` + unit tests

**Files (2):** `src/db/catalog.ts` (modify), `tests/unit/catalog.test.ts` (modify)

**Actions (5):**
1. Em `src/db/catalog.ts`, exportar `findRequiredColumns(oid: number): Promise<Array<{ name: string; hasDefault: boolean }>>`. SQL:
   ```sql
   SELECT a.attname::text AS name,
          (d.adbin IS NOT NULL) AS has_default
     FROM pg_catalog.pg_attribute a
     LEFT JOIN pg_catalog.pg_attrdef d
       ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE a.attrelid = $1::oid
      AND a.attnum > 0
      AND NOT a.attisdropped
      AND a.attnotnull = true
    ORDER BY a.attnum
   ```
   Mapear `has_default` snake → `hasDefault` camel (convencao D24).
2. Adicionar bloco em `tests/unit/catalog.test.ts` para `findRequiredColumns` — sao testes contra mock de `query()` (existing pattern em catalog.test.ts) ou minimal integration via beforeAll local. **Decisao:** seguir pattern do `assertTableExists` test no arquivo (provavelmente mock `query`). Verificar pattern existente antes de implementar.
3. Casos minimos (3+):
   - Tabela com 2 colunas NOT NULL, 1 com default, 1 sem default → retorna 2 entries, hasDefault correto
   - Tabela com 0 colunas NOT NULL → retorna `[]`
   - Tabela com colunas dropadas (`attisdropped = true`) → ignoradas no resultado
4. Garantir que o teste de `assertTableExists` continua passando (sem regressao em catalog.test.ts).
5. Verificar cobertura `src/db/catalog.ts` permanece >= 95% (gate herdado).

**Acceptance:**
- [ ] `npm run typecheck && npm run lint` zero
- [ ] 3+ novos unit tests verde para `findRequiredColumns`
- [ ] Cobertura `src/db/catalog.ts` >= 95%
- [ ] Total tests verde apos T01-1: 208 base + 3+ = 211+ (sem regressao)

---

## T01-2 — `dml-sql.ts` builders + `buildWhereClause` + unit tests

**Files (2):** `src/db/dml-sql.ts` (new), `tests/unit/dml-sql.test.ts` (new)

**Actions (7):**
1. `src/db/dml-sql.ts` exporta:
   ```ts
   export type BuiltSql = { sql: string; params: ReadonlyArray<unknown> };
   export type BuiltMutationSql = BuiltSql & { whereSql: string; whereParams: ReadonlyArray<unknown> };

   export function buildInsertSql(
     schema: string, table: string,
     values: Record<string, unknown>,
     returning: ReadonlyArray<string>,
   ): BuiltSql;

   export function buildUpdateSql(
     schema: string, table: string,
     set: Record<string, unknown>,
     where: Record<string, unknown>,
   ): BuiltMutationSql;

   export function buildDeleteSql(
     schema: string, table: string,
     where: Record<string, unknown>,
   ): BuiltMutationSql;
   ```
   Helper interno (nao exportado): `buildWhereClause(where, startIndex): { sql: string; params: ReadonlyArray<unknown> }`.
2. `buildInsertSql`:
   - `values = {}` → `INSERT INTO "schema"."table" DEFAULT VALUES [RETURNING ...]`
   - `values = {col: v, ...}` → `INSERT INTO "schema"."table" ("col") VALUES ($1) [RETURNING ...]`
   - `returning = ['*']` → `RETURNING *`
   - `returning = []` → omite RETURNING
   - `returning = ['id', 'name']` → `RETURNING "id", "name"`
   - Identifier escaping via `escapeIdent`/`escapeQualifiedRef`. Values sempre em params (nunca inline).
3. `buildUpdateSql`:
   - SET keys ordem inserido — usar `Object.entries(set)` (preserva ordem em ES2017+)
   - Params: primeiro os values de SET ($1..$N), depois os values de WHERE ($N+1..$M)
   - Use `buildWhereClause(where, set.size + 1)` para gerar o WHERE com indices corretos
   - SQL final: `UPDATE "schema"."table" SET "col1" = $1, "col2" = $2 WHERE "col3" = $3`
   - Retornar `{ sql, params, whereSql, whereParams }` para que o tool possa reusar `estimateAffected(schema, table, whereSql, whereParams)`
4. `buildDeleteSql`:
   - `DELETE FROM "schema"."table" WHERE <where>`
   - Use `buildWhereClause(where, 1)` (startIndex = 1, sem SET na frente)
   - Retornar `{ sql, params, whereSql, whereParams }` (params === whereParams para DELETE)
5. `buildWhereClause(where, startIndex)`:
   - Cada entry: se `value === null` → `"col" IS NULL` (sem param); caso contrario `"col" = $N` (incrementa contador)
   - Junta com ` AND `
   - Empty where → retorna `{ sql: '', params: [] }` (caller decide reject — defesa em profundidade no builder seria redundante com Zod refine, mas o resultado vazio nao gera SQL invalido para INSERT que nao tem WHERE)
6. Unit tests em `tests/unit/dml-sql.test.ts` — minimo 20 casos:
   - **`buildWhereClause`** (5+):
     - `{}` → empty
     - `{ id: 1 }` startIndex=1 → `"id" = $1` params `[1]`
     - `{ id: 1, name: 'a' }` → `"id" = $1 AND "name" = $2` params `[1, 'a']`
     - `{ deleted_at: null }` → `"deleted_at" IS NULL` params `[]`
     - `{ id: 1, deleted_at: null }` → `"id" = $1 AND "deleted_at" IS NULL` params `[1]`
     - startIndex=3 → params comecam em `$3`
     - Key com `"` interno → `escapeIdent` duplica corretamente
   - **`buildInsertSql`** (7+):
     - `{ name: 'a' }` + `['*']` → `INSERT INTO "public"."t" ("name") VALUES ($1) RETURNING *` params `['a']`
     - `{ name: 'a', age: 30 }` + `['id']` → 2 colunas, 2 params, `RETURNING "id"`
     - `{}` + `['*']` → `INSERT INTO "public"."t" DEFAULT VALUES RETURNING *` params `[]`
     - `{ col: null }` → `INSERT INTO ... ("col") VALUES ($1)` params `[null]` (NULL via param, nao IS NULL)
     - `returning = []` → omite RETURNING
     - `returning = ['id', 'created_at']` → `RETURNING "id", "created_at"`
     - Schema/table com `"` → escape correto
   - **`buildUpdateSql`** (5+):
     - `set: { name: 'b' }`, `where: { id: 1 }` → `UPDATE ... SET "name" = $1 WHERE "id" = $2` params `['b', 1]`
     - SET 2 cols + WHERE 2 cols → params em ordem `[set1, set2, where1, where2]`
     - SET com null → `"col" = $N` params `[null]` (NULL literal, nao IS NULL)
     - WHERE com null → `"col" IS NULL` (IS NULL apenas em WHERE)
     - `whereSql`/`whereParams` corretos para reuso em `estimateAffected`
   - **`buildDeleteSql`** (3+):
     - `where: { id: 1 }` → `DELETE FROM ... WHERE "id" = $1` params `[1]`
     - WHERE 2 cols + null mix → IS NULL correto
     - `whereSql === sql.substring(sql.indexOf('WHERE '))` ou simplesmente verificar `whereSql` e `whereParams` separadamente
7. Cobertura `src/db/dml-sql.ts` >= 95% (stop #7).

**Acceptance:**
- [ ] `npm run typecheck && npm run lint` zero
- [ ] 20+ unit tests verde em `dml-sql.test.ts`
- [ ] Cobertura `dml-sql.ts` >= 95%
- [ ] Total tests verde apos T01-2: ~231+ (208 base + 3+ catalog + 20+ dml-sql)

---

## Stop conditions herdadas (spec §6)
- **Stop #4** (identifier injection): unit test em `buildWhereClause` com key `'col"' ` deve gerar `"col"""` quoted — provar com test explicito
- **Stop #5** (NOT NULL warning vazio): `findRequiredColumns` deve retornar entries quando `attnotnull=true` E `attisdropped=false` — cobertura 3 cenarios
- **Stop #7** (cobertura `dml-sql.ts` < 90%): testes 20+ casos devem garantir 95%
