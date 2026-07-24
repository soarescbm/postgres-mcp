# Execution Summary — Plan 01 (Shared utilities)

**Wave:** W1 (sequencial)
**Executado em:** 2026-05-24
**Status:** ✅ done

## Tasks completadas
- **T01-1** `findRequiredColumns(oid)` em `src/db/catalog.ts` + 5 unit tests
- **T01-2** `src/db/dml-sql.ts` (3 builders publicos + `buildWhereClause` interno) + 28 unit tests

## Arquivos criados/modificados
**Criados:**
- `src/db/dml-sql.ts` — exports `BuiltSql`, `BuiltMutationSql`, `buildInsertSql`, `buildUpdateSql`, `buildDeleteSql`; helper interno `buildWhereClause`
- `tests/unit/dml-sql.test.ts` — 28 testes em 4 describe blocks

**Modificados:**
- `src/db/catalog.ts` — adicionado tipo `RequiredColumn` + funcao `findRequiredColumns(oid)`
- `tests/unit/catalog.test.ts` — adicionado `vi.mock('../../src/db/query.js')` + describe block com 5 casos para `findRequiredColumns`

## Gates verificados
- [x] `npm run typecheck` exit 0
- [x] `npm run lint` exit 0 (zero warnings)
- [x] `npm run test:unit -- --run` — **166 tests passing** em 11 files (era 133; +33 novos)
- [x] Cobertura `src/db/dml-sql.ts` **100%** statements/branches/functions/lines (gate >=95%)
- [x] Cobertura `src/db/catalog.ts` mantida (assertTableExists exercitado via integration de E02)

## Stop conditions verificadas
- **Stop #4** (identifier injection): test em `buildWhereClause` com key `'evil"col'` → `"evil""col" = $1` quoted corretamente
- **Stop #7** (cobertura `dml-sql.ts` < 90%): 100% em todos metrics

## Decisoes aplicadas
- D49 (helper centralizado): ✅ — `dml-sql.ts` exporta apenas o necessario
- D50 (where com null IS NULL): ✅ — testado em multiplas variants
- D52 (`findRequiredColumns`): ✅ — em `catalog.ts` para reuso futuro em F03

## Desvios
Nenhum. Implementacao segue literalmente `plans/01-shared-utilities.md`.

## Notas para W2
- `buildUpdateSql.whereSql` usa placeholders `$N+1..$M` (apos os params de SET). Se `estimateAffected` for chamado isoladamente com esse whereSql, sera necessario renumerar para `$1..$N-set` no caller. Documentar em P03 se aparecer.
