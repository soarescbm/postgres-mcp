# Execution Summary — Plan 04 (drop_table)

**Wave:** W2 (paralelo)
**Executado em:** 2026-05-24
**Status:** ✅ done

## Task completada
- **T04-1** `src/tools/drop-table.ts` (tool com FK + view warnings em preview) + `tests/integration/tools/drop-table.test.ts` (8 tests)

## Arquivos criados
- `src/tools/drop-table.ts`
- `tests/integration/tools/drop-table.test.ts`

## Arquivos modificados (bugfix lateral)
- **`src/db/catalog.ts`** — bug em `findDependentViews` corrigido: `ORDER BY n.nspname, c.relname` → `ORDER BY schema, name` (aliases). Postgres rejeitava com `ORDER BY expressions must appear in select list` em SELECT DISTINCT.

## Testes — 8 passing
Cobertura: drop simples, preview-nao-remove (stop #3), drop com FK + cascade, drop com FK sem cascade (erro), preview com view dependente (Stop #4), if_exists no-op, cascade=true sem aviso "DROP will fail", e variante extra.

## Gates verificados
- [x] `npm run typecheck && lint` exit 0
- [x] 8/8 integration tests passing
- [x] Cobertura `src/tools/drop-table.ts` **100% stmts** / 85.71% branches / 100% lines

## Stop conditions
- **Stop #3** (preview remove): Test 2 prova `tableExists` true em preview ✅
- **Stop #4** (warning de dependencies): Test 5 prova `warnings.some(w => w.includes('dependent_v'))` ✅

## Decisoes aplicadas
- D63 (FKs + views/MVs via findDependentViews + listAffectedDependencies), D67 (if_exists)

## Desvios
1. **`catalog.ts` modificado fora do escopo declarado (2 files)** — bug bloqueante descoberto durante implementacao. Conforme excecao da regra "modify only listed files unless it blocks the task". O bug estava no codigo de P01 e impedia que `findDependentViews` funcionasse contra Postgres real. Fix: 1-line change no ORDER BY clause.
2. **Test 3 ajustado ao comportamento real do Postgres CASCADE** — plan dizia que CASCADE remove `parents_t` E `children_t`; comportamento real: remove apenas a tabela alvo + FK constraints (nao tabelas filhas). Test adjustado para `parents_t` removida, `children_t` ainda existe sem FK.
