# Execution Summary — Plan 06 (drop_index)

**Wave:** W2 (paralelo)
**Executado em:** 2026-05-24
**Status:** ✅ done

## Task completada
- **T06-1** `src/tools/drop-index.ts` (tool com PK/UNIQUE safety check) + `tests/integration/tools/drop-index.test.ts` (7 tests)

## Arquivos criados
- `src/tools/drop-index.ts`
- `tests/integration/tools/drop-index.test.ts`

## Arquivos modificados
- **`src/db/errors.ts`** — adicionado mapping `2BP01 → CONSTRAINT_VIOLATION` em `PG_CODE_MAP`. Necessario para test #4b verificar erro de execute quando Postgres rejeita drop de PK index (`dependent_objects_still_exist`).

## Testes — 7 passing
1. Drop normal
2. Preview NAO remove (stop #3)
3. if_exists no-op
4a. Drop PK warning em preview
4b. Drop PK execute rejeitado (`pgCode === '2BP01'`)
5. UNIQUE constraint warning em preview
6. INDEX_NOT_FOUND quando indice inexiste e `if_exists:false`
7. Defense-in-depth extra de preview idempotente

## Gates verificados
- [x] `npm run typecheck && lint` exit 0
- [x] 7/7 integration tests passing
- [x] Cobertura `src/tools/drop-index.ts` **100% stmts** / 90% branches / 100% funcs/lines

## Stop conditions
- **Stop #3** (preview remove indice): Tests 2, 4a, 5 provam ✅

## Decisoes aplicadas
- D66 (PK/UNIQUE warning via findIndexDetails), D67 (if_exists), novo codigo semantico `INDEX_NOT_FOUND` (analogo a TABLE_NOT_FOUND)

## Desvios
1. **`errors.ts` modificado** — mapping `2BP01` adicionado conforme pre-check da task. Documentado no plan 06 ("Notas para wrapDbError"). Necessario para asserir `data.pgCode === '2BP01'` em Test 4b.
