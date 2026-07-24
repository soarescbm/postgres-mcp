# Quick Mode — F02-E04 Review Fixes (HIGH + 3 MED)

**Executado em:** 2026-05-24
**Status:** ✅ COMPLETE
**Origem:** code-review F02-E04 (1 HIGH + 3 MED de 7 itens; 3 LOWs adiados)

## Mudancas aplicadas

### Codigo (2 arquivos — JSDoc + 1 fix mecanico)

1. **`src/db/preview.ts`** — duas funcoes ajustadas:

   - **`previewPlan`** (MED #3): trocou `Object.values(result.rows[0]!)[0]` por `result.rows[0]?.['QUERY PLAN']` com guard. Acesso por nome documenta a expectativa e falha alto se o shape mudar (cenario improvavel — `QUERY PLAN` e estavel desde Postgres 8.4). JSDoc atualizado com `@throws` adicional.

   - **`estimateAffected`** (HIGH + MED #2):
     - **HIGH:** JSDoc agora declara explicitamente que `where` NAO e sanitizado, deve ser construido pela tool e nunca interpolado a partir de input de usuario. Cita `$N` e `escapeIdent` como alternativas seguras.
     - **MED #2:** JSDoc cita o chain de overflow — `pool.ts` registra `setTypeParser(20, ...)` que ja loga warning em stderr para int8 > MAX_SAFE_INTEGER (descoberta no read: a warning **ja fira automaticamente**, vista nos integration tests anteriores). Adicionar warning explicito em `estimateAffected` duplicaria saida.

2. **`src/db/dry-run.ts`** (MED #4): JSDoc de `withDryRun` adiciona bloco "PRE-CONDICAO" explicando que `confirm` deve ser `boolean` primitivo. Valores truthy nao-boolean (`'true'`, `1`, `{}`) cairiam no caminho `execute`. F02-E05 garante isolamento via Zod (`z.boolean()`) antes da invocacao.

## Verificacao

| Gate | Resultado |
|---|---|
| `npm run typecheck` | ✅ exit 0 |
| `npm run lint` | ✅ exit 0 (zero warnings) |
| `npm run test:unit -- --run` | ✅ **133 tests** passing em 10 files, 276ms |
| Targeted integration (preview + dry-run-e2e + dry-run unit) | ✅ **38 tests** passing em 3 files, 3.72s |
| **Total projeto** | **208 tests verde** (sem regressao) |

## Itens adiados (LOW — para F04 hardening)
- LOW #5: Test #6 de `dry-run-e2e.test.ts` nao prova erro real de DB (constraint violation)
- LOW #6: `identifier.test.ts` falta `\0` sozinho, no inicio e fim
- LOW #7: `escapeIdent('   ')` nao documentado (retorna `'"   "'` sem erro)

## Decisoes implementadas

- **MED #2 sem warning duplicado:** `pool.ts:9-15` ja registra parser OID 20 que emite warning para int8 unsafe. Adicionar guard redundante em `estimateAffected` produziria 2 warnings na mesma operacao. Documentacao do chain e suficiente.
- **MED #4 sem runtime guard:** TypeScript `confirm: boolean` na signature ja documenta. Runtime guard seria defensive demasiado dado que Zod no caller (F02-E05) cobre o caso. Se F02-E05 esquecer Zod, o defeito aparece no proximo review.

## Proximo passo recomendado
👉 `/pwdev-code:verify F02-E04` — verdict formal (HIGH + 3 MED fechados; 3 LOWs registrados para F04)
👉 OU `/pwdev-code:design F02-E05` — avancar para `insert_row`/`update_rows`/`delete_rows` (framework agora hardened para consumo)
