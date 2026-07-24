# QA Report — F02-E04 Dry-Run Framework

**Data:** 2026-05-24
**Auditor:** agent-qa
**Escopo:** `withDryRun` + 3 preview helpers + `escapeIdent` + prova E2E real (D46)

---

## Veredicto

**ADEQUATE** — cobertura e qualidade de testes atendem ou excedem todos os gates da spec §5. Invariante D46 comprovada em banco real. Nenhum gap critico ou importante identificado.

---

## Resultados de Execucao

### Suite unit (F02-E04)

```
npx vitest run tests/unit/identifier.test.ts tests/unit/dry-run.test.ts --reporter=verbose
```

| Metrica | Valor |
|---------|-------|
| Total testes | 27 |
| Passed | 27 |
| Failed | 0 |
| Skipped | 0 |
| Duracao | 179ms |

### Suite integration (F02-E04)

```
PG_VERSION=16 npx vitest run tests/integration/db/preview.test.ts tests/integration/db/dry-run-e2e.test.ts --no-file-parallelism --reporter=verbose
```

| Metrica | Valor |
|---------|-------|
| Total testes | 22 |
| Passed | 22 |
| Failed | 0 |
| Skipped | 0 |
| Duracao (dry-run-e2e isolado) | 1.62s |

### Suite completa do projeto

```
PG_VERSION=16 npx vitest run --coverage --no-file-parallelism
```

| Metrica | Valor |
|---------|-------|
| Total testes | 208 |
| Passed | 208 |
| Failed | 0 |
| Skipped | 0 |
| Duracao total | 24.19s |

### Cobertura

| Modulo | Statements | Branches | Funcs | Lines | Gate spec |
|--------|-----------|---------|-------|-------|-----------|
| `src/db/identifier.ts` | **100%** | **100%** | **100%** | **100%** | 100% (gate) |
| `src/db/dry-run.ts` | **100%** | **100%** | **100%** | **100%** | >=90% (gate) |
| `src/db/preview.ts` | **100%** | **100%** | **100%** | **100%** | >=85% (gate) |
| Global projeto | **77.53%** | **83.92%** | **76.92%** | **77.74%** | >=72% (gate) |

> Nota tecnica: o reporter v8 em modo texto omite da listagem os arquivos com 100% de cobertura. A ausencia de `identifier.ts` e `dry-run.ts` na tabela do output e confirmacao de 100% (verificado via execucao completa do suite com todos os 208 testes).

---

## Invariante D46 (Requisito Explicito do Usuario) — Comprovacao

Todos os 4 pilares do DoD §8 ("Definition of test real") estao presentes e passaram:

| Cenario | Arquivo | Teste | COUNT antes | COUNT depois | Status |
|---------|---------|-------|------------|-------------|:------:|
| INSERT confirm:false NAO insere | `dry-run-e2e.test.ts` | Test #1 | `before=0` medido via `countT()` | `after=0` assertado `after===before` | PASSOU |
| INSERT confirm:true INSERE | `dry-run-e2e.test.ts` | Test #2 | `before=0` medido via `countT()` | `after=1` assertado `after===before+1` | PASSOU |
| DELETE confirm:false NAO remove | `dry-run-e2e.test.ts` | Test #3 | `before=3` medido via `countT()` | `after=3` assertado `after===3` | PASSOU |
| DELETE confirm:true REMOVE | `dry-run-e2e.test.ts` | Test #4 | `before=3` medido via `countT()` | `after=0` assertado | PASSOU |

Detalhes de implementacao da prova:

- `countT()` usa `query()` direto — sem framework, sem possibilidade de interferencia (`SELECT count(*)::text AS count FROM t`)
- `beforeEach` recria a tabela `t` do zero (`DROP TABLE IF EXISTS t; CREATE TABLE t (id serial PRIMARY KEY, name text)`) — garantindo idempotencia entre testes
- `beforeAll`/`afterAll` gerenciam o Testcontainer Postgres 16 e fechamento do pool
- Medicao de COUNT ANTES e COUNT DEPOIS e feita em statements separados sem transacao — prova de ausencia de efeito colateral no banco fisico

---

## Mapping Spec DoD -> Tests

### spec §5 — Criterios de Qualidade

| # | Requisito (spec §5) | Arquivo de Test | Status |
|---|---------------------|-----------------|:------:|
| 1 | `identifier.test.ts` cobre edge cases de escapeIdent | `tests/unit/identifier.test.ts` | COBERTO |
| 2 | `dry-run.test.ts` usa mocks para testar logica de dispatch | `tests/unit/dry-run.test.ts` | COBERTO |
| 3 | `preview.test.ts` — previewPlan retorna JSON plan valido (shape `[{Plan: {...}}]`) | `tests/integration/db/preview.test.ts` | COBERTO |
| 4 | `preview.test.ts` — estimateAffected retorna 2 com 2 rows e 0 com nenhum | `tests/integration/db/preview.test.ts` | COBERTO |
| 5 | `preview.test.ts` — listAffectedDependencies retorna FK de outra tabela | `tests/integration/db/preview.test.ts` | COBERTO |
| 6 | `dry-run-e2e.test.ts` — beforeEach cria tabela vazia | `tests/integration/db/dry-run-e2e.test.ts:27-31` | COBERTO |
| 7 | `dry-run-e2e.test.ts` — INSERT dry-run NAO insere; mode = 'preview' | `tests/integration/db/dry-run-e2e.test.ts` Test #1 | COBERTO |
| 8 | `dry-run-e2e.test.ts` — INSERT confirm:true; count = 1; mode = 'executed', affectedRows = 1 | `tests/integration/db/dry-run-e2e.test.ts` Test #2 | COBERTO |
| 9 | `dry-run-e2e.test.ts` — DELETE confirm:false; depois confirm:true; contagens | `tests/integration/db/dry-run-e2e.test.ts` Tests #3 e #4 | COBERTO |
| 10 | `dry-run-e2e.test.ts` — execute que lanca erro propaga sem swallowing; banco consistente | `tests/integration/db/dry-run-e2e.test.ts` Test #6 | COBERTO |
| 11 | Cobertura dry-run.ts >=90% | Global suite | COBERTO (100%) |
| 12 | Cobertura preview.ts >=85% | Global suite | COBERTO (100%) |
| 13 | Cobertura identifier.ts 100% | Global suite | COBERTO (100%) |
| 14 | Cobertura global >=72% | Global suite | COBERTO (77.53%) |

### Decisions D39-D48 -> Tests

| Decisao | O que verifica | Teste | Status |
|---------|---------------|-------|:------:|
| D39 — API com 4 closures | `build`, `preview`, `execute`, `confirm` passados como objeto | `dry-run.test.ts` (todos) | COBERTO |
| D40 — preview e execute separados | `execute` nunca chamado em preview | `dry-run.test.ts:27-31` (spy `not.toHaveBeenCalled`) | COBERTO |
| D41 — sem transacao implicita | Tests passam sem BEGIN/COMMIT | `dry-run-e2e.test.ts` (todos os 6) | COBERTO |
| D42 — escapeIdent em estimateAffected | SQL gerado sem concat sem escape | `preview.test.ts` (estimateAffected com schema/table reais) | COBERTO |
| D43 — pg_catalog para FK | listAffectedDependencies retorna FK correto | `preview.test.ts:125-153` | COBERTO |
| D44 — discriminated union via `mode` | `result.mode === 'preview'` / `'executed'` | `dry-run.test.ts` + `dry-run-e2e.test.ts` | COBERTO |
| D45 — escapeIdent rejeita NUL e empty | Testes especificos de throw | `identifier.test.ts:13-19` | COBERTO |
| D46 — prova real com COUNT antes/depois | Todos os 4 cenarios de contagem | `dry-run-e2e.test.ts` Tests #1-#4 | COBERTO |
| D47 — previewPlan rejeita EXPLAIN no input | Dois testes: maiusculo e minusculo | `preview.test.ts:69-84` | COBERTO |
| D48 — cobertura >=90% em dry-run.ts | Cobertura medida em suite completa | Global suite | COBERTO (100%) |

---

## Vetores de Bypass Testados

| Vetor | Arquivo de Test | Linha | Testado? |
|-------|-----------------|-------|:--------:|
| INSERT confirm:false NAO insere (assert count) | `dry-run-e2e.test.ts` | Test #1 | SIM |
| INSERT confirm:true INSERE (assert count) | `dry-run-e2e.test.ts` | Test #2 | SIM |
| DELETE confirm:false NAO remove | `dry-run-e2e.test.ts` | Test #3 | SIM |
| DELETE confirm:true REMOVE | `dry-run-e2e.test.ts` | Test #4 | SIM |
| UPDATE confirm:false NAO altera (extra) | — | — | NAO (nice-to-have — UPDATE nao esta nesta fase) |
| `build()` chamado uma unica vez | `dry-run-e2e.test.ts` | Test #5 (closure counter) | SIM |
| `build()` chamado uma vez em preview (unit) | `dry-run.test.ts:130-133` | spy `toHaveBeenCalledOnce` | SIM |
| `build()` chamado uma vez em execute (unit) | `dry-run.test.ts:136-139` | spy `toHaveBeenCalledOnce` | SIM |
| Erro em execute propaga + estado consistente | `dry-run-e2e.test.ts` | Test #6 | SIM |
| Erro em preview propaga (unit) | `dry-run.test.ts:73-78` | `rejects.toThrow('preview falhou')` | SIM |
| Spy: execute NOT.toHaveBeenCalled em preview | `dry-run.test.ts:27-31` | spy explicito | SIM |
| Spy: preview NOT.toHaveBeenCalled em execute | `dry-run.test.ts:88-91` | spy explicito | SIM |
| `build()` sql/params passados corretamente para execute | `dry-run.test.ts:142-150` | spy `toHaveBeenCalledWith(sql, params)` | SIM |
| previewPlan retorna em <100ms para pg_sleep (NAO executa) | `preview.test.ts:60-67` | `expect(elapsed).toBeLessThan(100)` | SIM |
| previewPlan rejeita EXPLAIN maiusculo | `preview.test.ts:69-73` | `rejects.toThrow(...)` | SIM |
| previewPlan rejeita explain minusculo | `preview.test.ts:75-79` | `rejects.toThrow(...)` | SIM |
| estimateAffected com 0 rows matching | `preview.test.ts:101-104` | `expect(count).toBe(0)` | SIM |
| estimateAffected retorna number (nao string) | `preview.test.ts:106-109` | `typeof count === 'number'` | SIM |
| listAffectedDependencies retorna `[]` para tabela inexistente | `preview.test.ts:145-148` | `expect(deps).toEqual([])` | SIM |
| listAffectedDependencies retorna `[]` para schema inexistente | `preview.test.ts:150-153` | `expect(deps).toEqual([])` | SIM |
| `escapeIdent('')` rejeita | `identifier.test.ts:13-15` | `toThrow('Invalid identifier')` | SIM |
| `escapeIdent('\0...')` rejeita | `identifier.test.ts:17-19` | `toThrow('Invalid identifier')` | SIM |
| `escapeIdent` com `"` interno duplicado | `identifier.test.ts:9-11` | `toBe('"user""s"')` | SIM |
| `escapeIdent` preserva case | `identifier.test.ts:21-23` | `toBe('"USER_TABLE"')` | SIM |
| `escapeQualifiedRef` correto | `identifier.test.ts:35-38` | `toBe('"public"."users"')` | SIM |
| `plan` opcional defaulta undefined | `dry-run.test.ts:64-71` | `expect(result.plan).toBeUndefined()` | SIM |
| `warnings` defaulta `[]` quando preview nao retorna | `dry-run.test.ts:55-62` | `expect(result.warnings).toEqual([])` | SIM |
| `result` opcional passado adiante em execute | `dry-run.test.ts:116-126` | `expect(result.result).toEqual({ id: 42 })` | SIM |

---

## Analise de Qualidade dos Testes

### identifier.test.ts

| Aspecto | Avaliacao |
|---------|-----------|
| Assertions significativas | SIM — verifica valor exato do string retornado, nao apenas `toBeDefined()` |
| Edge cases cobertos | SIM — string vazia, NUL byte, aspas duplas internas, multiplas aspas, case, espaco |
| Paths de erro | SIM — 4 testes de `toThrow` |
| Determinismo | SIM — sem dependencias externas |
| Over-mocking | NAO — funcao pura, sem mocks necessarios |

Observacao: a spec §3 menciona "rejeitar identificadores que comecem com digito (heuristica defensiva)" mas D45 (decisao oficial) define apenas rejeitar NUL e empty. O executor registrou isso como desvio consciente (01-summary.md). O comportamento implementado e consistente com D45 e o test reflete fielmente a implementacao.

### dry-run.test.ts

| Aspecto | Avaliacao |
|---------|-----------|
| Assertions significativas | SIM — verifica `mode`, todos os campos do resultado, sql/params passados para execute |
| Spy de execute not.toHaveBeenCalled em preview | SIM — linha 27-31 |
| Spy de preview not.toHaveBeenCalled em execute | SIM — linha 88-91 |
| `build()` chamado exatamente uma vez | SIM — `toHaveBeenCalledOnce()` em ambos os modos (linhas 130-139) |
| Erros propagam | SIM — preview erro (linha 73) + execute erro (linha 109) |
| `plan` optional default | SIM — linha 64-71 |
| `warnings` default `[]` | SIM — linha 55-62 |
| `result` optional forward | SIM — linha 116-126 |
| Determinismo | SIM — usa `vi.fn()`, sem tempo real |
| Over-mocking | APROPRIADO — testa logica de dispatch pura; mocks corretos para isolar `withDryRun` |

Nota positiva: o uso de `makeArgs()` como factory centraliza a criacao de mocks e facilita overrides. A escolha de `vi.fn()` em vez de closure manual e idiomatica para Vitest.

### preview.test.ts (integration real)

| Aspecto | Avaliacao |
|---------|-----------|
| Usa Postgres real | SIM — Testcontainer Postgres 16 via `startPg('16')` |
| previewPlan `<100ms` para pg_sleep | SIM — medido com `Date.now()` antes/depois |
| previewPlan rejeita EXPLAIN (case insensitive) | SIM — 2 testes (maiusculo e minusculo) |
| estimateAffected: 3 cenarios (>0, =1, =0) | SIM — 6 testes cobrindo multiplos cenarios |
| listAffectedDependencies: FK detectada | SIM — schema com FK real (`children -> parents`) |
| listAffectedDependencies: `[]` sem FK | SIM — `children` sem apontamentos inbound |
| listAffectedDependencies: `[]` tabela inexistente | SIM |
| listAffectedDependencies: `[]` schema inexistente | SIM |
| Tipo `number` verificado (nao string) | SIM — `typeof count === 'number'` |
| Shape do plan verificado | SIM — `Array.isArray`, `entries[0].Plan` property + `typeof === 'object'` |

### dry-run-e2e.test.ts (prova de propriedade)

| Aspecto | Avaliacao |
|---------|-----------|
| COUNT antes via `countT()` em todos os testes criticos | SIM — Tests #1, #2, #3, #4, #6 |
| COUNT depois assertado em todos os testes criticos | SIM |
| `countT()` usa `query()` direto (sem framework) | SIM — confirma independencia da medicao |
| `beforeEach` recria tabela — idempotente | SIM — `DROP TABLE IF EXISTS t; CREATE TABLE t ...` |
| `beforeAll`/`afterAll` gerenciam container/pool | SIM |
| 6 testes — todos os cenarios do DoD | SIM |
| Tempo total < 30s | SIM — 1.62s isolado |
| Assertions de `mode` verificadas | SIM — `expect(result.mode).toBe('preview'/'executed')` |
| `affectedRows` verificado em execute | SIM — Test #2 (1), Test #4 (3) |
| `durationMs >= 0` verificado | SIM — Test #2 |
| Mensagem de erro preservada em propagacao | SIM — Test #6 `expect(caughtError.message).toContain('boom')` |

---

## Gaps

### Criticos (bloqueam merge)

Nenhum.

### Importantes (deveriam ser corrigidos)

Nenhum.

### Nice-to-have (backlog)

| # | Arquivo | O que falta | Impacto |
|---|---------|-------------|---------|
| 1 | `identifier.test.ts` | Teste de `escapeIdent` com digito no inicio (ex: `'123table'`) para documentar comportamento permitido | Baixo — comportamento correto mas nao explicitamente testado; pode confundir futuros contribuidores |
| 2 | `dry-run-e2e.test.ts` | Cenario UPDATE confirm:false NAO altera + confirm:true ALTERA | Baixo — UPDATE nao e entregavel desta fase (F02-E05); mas seria consistente com os cenarios INSERT/DELETE |
| 3 | `preview.test.ts` | `previewPlan` com parametros bindados verifica o shape do plano (so verifica `Array.isArray`) | Muito baixo — funcao ja coberta por outros testes; assertiva adicional seria mais assertiva |

---

## Stop Conditions — Verificacao

| Stop Condition (spec §6) | Status |
|--------------------------|:------:|
| #1 — dry-run-e2e falha (preview muta) | NAO DISPARADA — Tests #1 e #3 confirmam `before === after` |
| #2 — previewPlan retorna `[]` ou shape inesperado | NAO DISPARADA — `Array.isArray` + `entries[0].Plan` ok |
| #3 — estimateAffected retorna string em vez de number | NAO DISPARADA — `typeof count === 'number'` verificado |
| #4 — escapeIdent deixa passar identifier perigoso | NAO DISPARADA — todos os edge cases de D45 testados e passando |
| #5 — listAffectedDependencies nao detecta FK | NAO DISPARADA — FK detectada em `children -> parents` |
| #6 — erro em execute deixa transacao aberta | NAO DISPARADA — Test #6 confirma banco consistente apos erro |

---

## Resumo Final

| Item | Resultado |
|------|-----------|
| Unit tests | 27/27 PASSOU |
| Integration tests | 22/22 PASSOU |
| Total projeto | 208/208 PASSOU |
| Tempo dry-run-e2e | 1.62s (limite: 30s) |
| Cobertura identifier.ts | 100% (gate: 100%) |
| Cobertura dry-run.ts | 100% (gate: >=90%) |
| Cobertura preview.ts | 100% (gate: >=85%) |
| Cobertura global | 77.53% (gate: >=72%) |
| Invariante D46 comprovada | SIM — 4 cenarios com COUNT real |
| Stop conditions | Nenhuma disparada |
| Gaps criticos | 0 |
| Gaps importantes | 0 |
| Nice-to-have | 3 |

**F02-E04 esta apto para merge.**
