# Execution Summary — Plan 05 (Registry + smoke)

**Wave:** W3 (sequencial; depende de W2 inteira)
**Executado em:** 2026-05-24
**Status:** ✅ done
**Tempo:** ~3 min (modificacoes triviais; verificacao integration ~28s)

## Task completada
- **T05-1** `src/tools/index.ts` (registry 6 → 9 tools) + `tests/integration/server.test.ts` (smoke 6 → 9) + nota retroativa em `F01-E02-schema-tools/execution/00-summary.md`

## Arquivos modificados
- `src/tools/index.ts` — adicionado imports `insertRow`, `updateRows`, `deleteRows`; array `tools` em ordem alfabetica de `name` (9 entradas)
- `tests/integration/server.test.ts` — `EXPECTED_TOOL_NAMES` expandido (9 nomes); `tools.length === 9`; descricao do test atualizada
- `.planning/phases/F01-E02-schema-tools/execution/00-summary.md` — nota retroativa datada com `2026-05-24`

## `tools/list` agora retorna 9 tools (ordem alfabetica)
```
delete_rows · describe_table · insert_row · list_constraints · list_indexes ·
list_schemas · list_tables · run_select · update_rows
```

## Gates verificados
- [x] `npm run typecheck` exit 0
- [x] `npm run lint` exit 0
- [x] `npm run build` exit 0
- [x] `PG_VERSION=16 npm run test:integration -- --run --no-file-parallelism` — **96 tests passing** em 15 files, 28.09s
- [x] `npm test -- --run` (unit + integration) — **262 tests passing** em 26 files
- [x] Smoke `tools/list` retorna 9 nomes em ordem alfabetica ✅

## Smoke estendido (tools/call insert_row via spawn)
Nao adicionado. Justificativa: suite integration ja em 28s (proximo do limite de 30s do spec); test isolado de P02 ja cobre o caminho end-to-end da tool; o protocolo MCP completo continua coberto pelos 2 `tools/call` existentes em `server.test.ts` (`describe_table` invalid input + `list_schemas`).

## Stop conditions
Nenhuma. Smoke MCP integro, regressao zero em F01 e F02-E04.

## Desvios
Nenhum.

## F02-E05 EXECUTE ✅
**3 DML tools entregues consumindo o framework F02-E04 hardened.**
- 5 arquivos src novos (3 tools + 1 dml-sql + 1 catalog extension)
- 4 arquivos test novos (1 unit dml-sql + 3 integration por tool)
- 3 arquivos modificados (index, server.test, F01-E02 summary)
- **+54 tests** (33 P01 unit + 21 W2 integration + 0 P05)
- Total projeto: **208 → 262 tests verde** (166 unit + 96 integration)

## Cobertura final por modulo
| Modulo | Cobertura |
|---|---|
| `src/db/dml-sql.ts` | 100% |
| `src/db/catalog.ts` (com `findRequiredColumns`) | mantida (assertTableExists integration) |
| `src/tools/insert-row.ts` | 100% stmts/funcs/lines (75% branches — `?? 0` unreachable) |
| `src/tools/update-rows.ts` | 100% stmts/funcs/lines |
| `src/tools/delete-rows.ts` | 100% stmts/funcs/lines (50% branches — `?? 0`) |

## Notas para review/verify
- **Desvio P03 documentado:** renumeracao de placeholders WHERE em `update_rows` via regex no handler (ver `03-summary.md`). Acao recomendada: avaliar refactoring em `buildUpdateSql` para expor whereSql normalizado.
- Branches `?? 0` em insert/delete sao invariante de runtime (pg sempre retorna rowCount em DML).
- Smoke estendido manual recomendado apos verify (subir docker + seed + `node dist/index.js` + chamar as 3 novas tools).

## Proximo passo
👉 `/pwdev-code:review F02-E05` — review code + QA acumulando o desvio do handler P03
👉 `/pwdev-code:verify F02-E05` — verdict formal (esperado APPROVED com 1 desvio menor)
👉 OU `/pwdev-code:design F03` — avancar para DDL tools (5 tools) reutilizando o framework + dml-sql pattern
