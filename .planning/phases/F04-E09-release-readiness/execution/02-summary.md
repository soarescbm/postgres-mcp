# Execution Summary — Plan 02 (e2e-smoke ponta-a-ponta)

**Wave:** W1 (paralelo com P01/P03)
**Executado em:** 2026-05-30
**Status:** ✅ done
**Tempo da suite:** 3.99s (build 0.5s + spawn + 10 chamadas + teardown)

## Task completada
- **T02-1** `tests/integration/e2e-smoke.test.ts` (345 linhas, 1 test grande)

## Arquivos criados
- `tests/integration/e2e-smoke.test.ts`

## Estrutura do test (1 spawn + named pipe + 10 chamadas)
1. `tools/list` → 14 tools confirmadas em ordem alfabetica
2. `tools/call list_schemas` → public + analytics
3. `tools/call describe_table users` → schema do seed
4. `tools/call run_select count users` → 5 (do seed)
5. `tools/call insert_row preview` → mode `'preview'`
6. `tools/call insert_row execute` → affectedRows 1
7. `tools/call update_rows execute` → affectedRows 1
8. `tools/call delete_rows execute` → affectedRows 1
9. `tools/call create_table smoke_t` → executed
10. `tools/call drop_table smoke_t` → executed

**Bonus:** chamada extra id=51 apos preview valida que `count(users)` permanece 5 (defense-in-depth de invariante D46).

## Gates verificados
- [x] `npm run typecheck` exit 0
- [x] `npm run lint` exit 0
- [x] `PG_VERSION=16 npx vitest run e2e-smoke.test.ts` — 1 test passing em 3.99s
- [x] Tempo < 30s (target spec §5)
- [x] 14 tools em `tools/list`
- [x] Preview NAO muta; execute muta

## Decisoes durante execucao
- **Seed via pool.query com fallback:** tentar executar `seed.sql` inteiro primeiro; se falhar, dividir por `;\s*\n` e executar 1 por 1. Trata multi-statement do driver `pg`.
- **`mcpCall` helper centralizado:** closure sobre `child` no escopo do modulo; cada chamada filtra resposta por `id`. Includes 2000-char snapshot de stderr no erro de timeout.
- **`Record<string, unknown>` em tipagem:** evita `any`, satisfaz strict.

## Stop conditions
- Stop #2 (flaky): nao disparada ✅ — 5s waitFor + 30s test total
- Stop #5 (>30s): nao disparada ✅ — 3.99s

## Desvios
- `mcpCall` usa `child` como closure (variavel de modulo) em vez de parametro — simplifica chamadas, compativel com D84
- Sem mkfifo (Node nao tem builtin) — `child.stdin.write` direto e suficiente

## Total integration apos E07-E08-E09 P02
- Era 162 (apos P01); agora **163** (era 159 base + 3 cleanup P01 + 1 e2e-smoke)
- Total projeto: **417 verde + 1 skip**
