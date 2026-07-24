# Plan 02 — "Teste real" E2E: dry-run-e2e.test.ts

**Wave:** W2 (sequencial; depende de P01 inteiro)
**Foco:** **prova de propriedade** do contrato dry-run vs execute usando Postgres real e `SELECT count(*)` antes/depois — requisito explicito do usuario
**Spec sections:** §5 dry-run-e2e (critico); §6 stop #1; §8 DoD section "Definition of teste real"
**Decisoes aplicadas:** D46 (test contract de E2E)
**Dependencias:** P01 completo (`withDryRun` exportada)

Este plan tem **1 unica task** intencionalmente — o test E2E sozinho carrega a invariante critica do framework. Sua ausencia ou falha invalida toda a F02-E04.

## Required Context
- `.planning/phases/F02-E04-dry-run-framework/spec.md` — §5 "dry-run-e2e", §8 "Definition of test real", §6 stop #1
- `.planning/phases/F02-E04-dry-run-framework/decisions.md` — D46
- `src/db/dry-run.ts` (de P01 T02)
- `src/db/query.ts` (`query()` para `SELECT count(*)` direto, sem framework)
- `tests/helpers/postgres.ts` (`startPg`)

---

## T02-1 — `tests/integration/db/dry-run-e2e.test.ts` — prova de propriedade

**Files (1):** `tests/integration/db/dry-run-e2e.test.ts` (new)

**Actions (7):**
1. **Setup** (`beforeAll`): `startPg('16')`; set env (DATABASE_URL, STATEMENT_TIMEOUT_MS=5000). **`beforeEach`**: drop+recreate tabela `t (id serial PRIMARY KEY, name text)` — vazia no inicio de cada test; idempotente
2. **Test #1 — INSERT dry-run NAO muta:** medir `before = COUNT(*)`; chamar `withDryRun({ confirm: false, build: () => ({sql:'INSERT INTO t(name) VALUES($1)', params:['alice']}), preview: async () => ({ estimatedRows: 1, warnings: [] }), execute: async (s, p) => { const r = await query(s, p); return { result: r, affectedRows: r.rowCount } } })`; verificar `result.mode === 'preview'`, `result.estimatedRows === 1`; medir `after = COUNT(*)`; **assertar `after === before` (== 0)** — prova que execute NAO foi chamado
3. **Test #2 — INSERT confirm MUTA:** mesmo setup; chamar com `confirm: true`; verificar `result.mode === 'executed'`, `result.affectedRows === 1`, `typeof result.durationMs === 'number'`; medir `after = COUNT(*)`; **assertar `after === before + 1` (== 1)** — prova que execute foi chamado
4. **Test #3 — DELETE dry-run NAO remove:** pre-inserir 3 rows; medir `before = 3`; chamar `withDryRun({ confirm: false, build: () => ({sql:'DELETE FROM t', params:[]}), ... })`; verificar `after === 3` (nada removido)
5. **Test #4 — DELETE confirm REMOVE:** mesma config com `confirm: true`; verificar `after === 0` (todos removidos), `affectedRows === 3`
6. **Test #5 — `build()` chamado exatamente uma vez:** spy via closure variable (`let calls = 0`); chamar com `confirm: true`; assertar `calls === 1` (nao duplica). Garantia para SQL nao-deterministico (raro mas semantica importa)
7. **Test #6 — Erro em execute propaga sem swallowing + estado consistente:** `execute` que lanca `new Error('boom')`; assertar promise rejects com mensagem `'boom'`; `after === before` (statement atomico — DB consistente)

**Acceptance:**
- [ ] Suite `dry-run-e2e.test.ts` 6 tests verde
- [ ] Em NENHUM caso de `confirm: false` a tabela e mutada (assert count idempotente)
- [ ] Em todos os casos de `confirm: true` a mutacao acontece
- [ ] Tempo total da suite <30s
- [ ] **Falha de qualquer test bloqueia execucao subsequente** (STOP condition #1 do spec)

---

## Stop conditions herdadas (spec §6)
- **Stop #1:** se test #1 ou #3 detectar mutacao em dry-run, **parar todo o trabalho** e investigar `withDryRun` dispatch. A invariante e nao-negociavel.

## Notas
- Tests usam `query()` direto (de `src/db/query.ts`) para `SELECT count(*)` — nao queremos passar pelo framework para verificar (evita recursao logica)
- A funcao `execute` passada para `withDryRun` faz `query(sql, params)` real — e a unica forma de exercitar a propriedade end-to-end
- Se P01 tem cobertura >=90% em `dry-run.ts` E P02 passa, a confianca no framework e MAXIMA — proximas DML tools (F02-E05) podem assumir o contrato sem retest
