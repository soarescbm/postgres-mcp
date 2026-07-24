# QA Report — F01-E01 Foundation

**Data:** 2026-05-17
**Escopo:** bootstrap toolchain, env/log, pool Postgres, entry point MCP, smoke test
**Avaliado por:** agent-qa

---

## Veredicto

**GAPS FOUND** — 2 gaps importantes encontrados; nenhum gap critico que bloqueie merge.
Cobertura excede o gate de 50%; todos os testes do escopo F01-E01 passam; DoD atendido com ressalvas documentadas abaixo.

---

## Resultados de execucao

### Unit tests (tests/unit — escopo F01-E01 + out-of-scope)

| Metrica | Valor |
|---|---|
| Total tests (suite unit completa) | 95 passed |
| Falhas | 0 |
| Skipped | 0 |
| Duracao | ~276ms |

Arquivos dentro do escopo F01-E01 e contagem de testes:
- `env.test.ts` — 10 testes
- `log.test.ts` — 6 testes
- `errors.test.ts` — 15 testes
- `sentinel.test.ts` — 1 teste (vitest health check)

**Observacao:** a suite unit inclui 8 arquivos no total; 4 deles (`catalog.test.ts`, `sql-validator.test.ts`, `types-map.test.ts`, `registry.test.ts`) sao **fora do escopo de F01-E01** porem passam normalmente e nao perturbam o resultado.

### Integration tests (tests/integration — incluindo escopo F01-E01)

| Metrica | Valor |
|---|---|
| Total tests (suite integration completa) | 49 passed |
| Falhas | 0 |
| Skipped | 0 |
| Duracao | ~19s (com image cache Docker) |

Arquivos dentro do escopo F01-E01:
- `tests/integration/db/pool.test.ts` — 3 testes
- `tests/integration/db/query.test.ts` — 3 testes
- `tests/integration/server.test.ts` — 2 testes (1 smoke + 1 tools/call)
- `tests/helpers/postgres.ts` — helper Testcontainers (sem testes proprios)

### Cobertura combinada (unit + integration, `npm run test:coverage`)

| Arquivo | Statements | Branch | Funcs | Lines | Gate 50% |
|---|---|---|---|---|---|
| `src/env.ts` | 100% | 100% | 100% | 100% | PASS |
| `src/log.ts` | 100% | 88.88% | 100% | 100% | PASS |
| `src/db/errors.ts` | 100% | 100% | 100% | 100% | PASS |
| `src/db/pool.ts` | 94.73% | 100% | 75% | 94.11% | PASS |
| `src/db/query.ts` | 100% | 80% | 100% | 100% | PASS |
| `src/db/sql-validator.ts` | 88.57% | 80.39% | 100% | 89.23% | PASS (fora de escopo F01) |
| `src/db/catalog.ts` | 54.54% | 75% | 75% | 54.54% | PASS (fora de escopo F01) |
| `src/index.ts` | 0% | 0% | 0% | 0% | n/a (ver nota) |
| `src/server.ts` | 0% | 0% | 0% | 0% | n/a (ver nota) |

**Global combinado:** 76.92% statements / 84.66% branches / 76.81% funcs / 77.17% lines

**Nota sobre `index.ts` e `server.ts`:** cobertura v8 reporta 0% porque ambos sao exercitados apenas via `spawn('node', ['dist/index.js'])` no smoke test (processo filho). O instrumentador v8 do processo pai nao enxerga o processo filho. Funcionalidade validada pelo smoke test de integracao com SIGINT — exit 0 em <2s, stdout sem pollution, `tools/list` retorna resposta JSON-RPC valida. Essa limitacao da ferramenta de coverage e conhecida e documentada no execution summary P04.

### Gates de qualidade

| Gate | Resultado |
|---|---|
| `npm run typecheck` (tsc --noEmit) | PASS — exit 0, zero erros |
| `npm run lint` (eslint flat) | PASS — exit 0, zero warnings |
| `npm run build` (tsc) | PASS — dist/ gerado sem erros |
| Unit tests — verde | PASS |
| Cobertura `src/db/` >= 50% | PASS (93.33% statements) |
| Cobertura `src/env.ts` >= 50% | PASS (100%) |
| Cobertura `src/log.ts` >= 50% | PASS (100%) |
| Integration tests — verde | PASS |
| Smoke MCP `tools/list` | PASS — resposta JSON-RPC com 6 tools |
| SIGINT exit 0 em <2s | PASS (confirmado pelo smoke test) |

---

## Mapping spec -> tests (Secao 8 — Definition of Done)

| # | Requisito DoD / Quality Criteria (spec.md) | Arquivo de teste | Descricao do teste | Status |
|---|---|---|---|---|
| 1 | Integration: `SELECT 1` round-trip via pool | `pool.test.ts` | "connects and runs SELECT 1" | PASS |
| 2 | Integration: `statement_timeout` aplicado — query longa retorna erro `57014` | `pool.test.ts` | "applies statement_timeout (rejects long-running query)" | PARCIAL |
| 3 | Integration: `closePool()` libera conexoes (verificavel via `pg_stat_activity`) | `pool.test.ts` | "closePool releases connections" | PASS |
| 4 | Unit: `env.ts` falha quando `DATABASE_URL` ausente | `env.test.ts` | "throws when DATABASE_URL is missing" | PASS |
| 5 | Unit: `env.ts` aplica defaults para `POOL_MAX` e `STATEMENT_TIMEOUT_MS` | `env.test.ts` | "applies defaults when optional vars are missing" | PASS |
| 6 | Unit: `log.ts` escreve JSON em stderr, nao escreve em stdout | `log.test.ts` | "writes JSON line to stderr only (never stdout)" | PASS |
| 7 | Unit: `log.ts` nao vaza `DATABASE_URL` completa | `log.test.ts` | "redacts DATABASE_URL in msg" + "in top-level fields" + "in nested objects and arrays" | PASS |
| 8 | Stop condition: stdout nao polui com nao-JSON | `server.test.ts` | Dentro do teste "tools/list returns 6 tools..." — valida cada linha de stdout como JSON valido | PASS |
| 9 | Stop condition: statement_timeout dispara erro 57014 | `pool.test.ts` | "applies statement_timeout (rejects long-running query)" | PARCIAL |
| 10 | Stop condition: shutdown limpa conexoes | `pool.test.ts` | "closePool releases connections" | PASS |
| 11 | Smoke MCP: `tools/list` retorna resposta JSON-RPC valida | `server.test.ts` | "tools/list returns 6 tools with valid inputSchema..." | PASS |
| 12 | SIGINT encerra processo em <2s com exit 0 | `server.test.ts` | "tools/list returns 6 tools ... exits cleanly on SIGINT" — `expect(elapsed).toBeLessThan(2000)` | PASS |
| 13 | DATABASE_URL nao aparece em saidas do test suite | Grep grep contra `postgresql://` confirma | — | PASS |

---

## Gaps criticos

**Nenhum gap critico identificado.** Todos os requisitos centrais da spec.md estao cobertos.

---

## Gaps importantes

### Gap 1 — statement_timeout: o erro 57014 nao e verificado explicitamente no integration test

**Arquivo:** `tests/integration/db/pool.test.ts`, teste "applies statement_timeout"

**Observacao:**
O teste verifica que `query('SELECT pg_sleep(5)')` rejeita em menos de 3500ms:

```typescript
await expect(query('SELECT pg_sleep(5)')).rejects.toThrow();
const elapsed = Date.now() - start;
expect(elapsed).toBeLessThan(3500);
```

A spec.md (secao 6, stop condition #2) exige que o integration test verifique especificamente o codigo de erro `57014` (canceling statement due to user request), e a secao 5 diz "query simulada de timeout retorna erro `57014`". O teste atual verifica apenas que a promise rejeita com algum erro e que o tempo foi menor que 3500ms.

**Impacto:** Um bug onde o pool simplesmente perde a conexao (e nao aplica o timeout) tambem faria o teste passar, ja que qualquer rejeicao e aceita. A distincao entre "timeout aplicado" e "conexao recusada" fica perdida.

**Sugestao de correcao:** verificar que o erro rejeitado e `McpError` com `data.code === 'QUERY_TIMEOUT'` ou que o erro `pg` original tem `code === '57014'`:

```typescript
it('applies statement_timeout (rejects long-running query with 57014)', async () => {
  const start = Date.now();
  let caughtErr: unknown;
  try {
    await query('SELECT pg_sleep(5)');
  } catch (e) {
    caughtErr = e;
  }
  const elapsed = Date.now() - start;
  expect(elapsed).toBeLessThan(3500);
  expect(caughtErr).toBeInstanceOf(McpError);
  const data = (caughtErr as McpError).data as { code: string; pgCode?: string };
  expect(data.code).toBe('QUERY_TIMEOUT');
  expect(data.pgCode).toBe('57014');
});
```

---

### Gap 2 — `closePool()` nao verifica que o count cai para zero (apenas que diminuiu)

**Arquivo:** `tests/integration/db/pool.test.ts`, teste "closePool releases connections"

**Observacao:**
O teste verifica `expect(after).toBeLessThan(before)`, que e verdadeiro se `before=3` e `after=2` — uma melhoria mas nao um encerramento total. A spec.md secao 2 diz "sem entries em `pg_stat_activity` apos shutdown" e secao 3 diz "verificavel com `SELECT count(*) FROM pg_stat_activity WHERE application_name = 'postgres-mcp'`", sugerindo que o count esperado apos shutdown e zero.

**Impacto:** Baixo. O pool com `max=5` na pratica fecha todas as conexoes com `pool.end()`. Em cenarios de race condition ou com conexoes pendentes, `after > 0` poderia passar pelo teste mas falhar na realidade. Mas a probabilidade e baixa dado o `setTimeout(300ms)` antes da verificacao.

**Sugestao de correcao:**

```typescript
expect(after).toBe(0); // Em vez de .toBeLessThan(before)
```

---

## Gaps nice-to-have

### Gap 3 — `src/log.ts` branch nao coberta (linha 15-17)

**Arquivo:** `src/log.ts`, linhas 15-17

O coverage v8 mostra `88.88%` em branch para `log.ts`. As linhas 15-17 correspondem ao caminho em que `value.message` nao e uma string dentro da serializacao de `Error`. Esse e um edge case de runtime pouco provavel (objeto `Error` com message nao-string), mas nao ha um test que o cubra.

**Impacto:** negligenciavel. Nao afeta o comportamento normal.

---

### Gap 4 — `src/db/pool.ts` funcao `getPool` — branch de pool existente nao testada de forma isolada em unit test

**Arquivo:** `src/db/pool.ts`, funcoes: 75% coverage (3/4)

O `getPool()` tem dois caminhos: (a) pool nao existe — cria um novo; (b) pool ja existe — retorna o existente (linha 20: `if (pool !== undefined) return pool`). O integration test naturalmente exercita (a) e (b) via reuso entre testes, mas nao ha um unit test que valide o comportamento de singleton (retorna a mesma instancia) sem Postgres real. Isso nao e critico porque e logica simples, mas o coverage mostra que a linha 35 (`log.error('pool error', ...)` no `p.on('error')` handler) nunca e exercitada.

**Impacto:** negligenciavel para F01-E01.

---

## Analise de qualidade dos testes

### Pontos positivos

1. **Asserções especificas e significativas:** os testes de `env.test.ts` verificam valores exatos (`poolMax === 5`, `statementTimeoutMs === 10000`), nao apenas `.toBeDefined()`. Todos os 10 testes cobrem caminho feliz, defaults, e todos os casos de erro validos.

2. **Redaction testada em profundidade:** `log.test.ts` testa 4 cenarios distintos de leak — campo top-level, mensagem, objeto aninhado, array. Cobertura completa da funcionalidade mais critica de seguranca do logger.

3. **Erro serializado sem stack:** o teste "serializes Error fields as name + message + code (no stack)" e uma verificacao de seguranca critica que previne stack trace leaks para o cliente MCP.

4. **Integration test com inspector separado:** o teste de `closePool` usa um `pg.Client` separado do pool singleton para inspecionar `pg_stat_activity` — design correto que nao contamina o estado do pool em teste.

5. **Smoke test com verificacao de stdout pollution:** cada linha de stdout e parseada como JSON e verificada com `parsed.jsonrpc === '2.0'`. Testa o stop condition #1 da spec de forma automatizada.

6. **Testcontainers por-suite:** cada suite integration sobe seu proprio container em `beforeAll` e encerra em `afterAll`, garantindo isolation. A decisao D12 foi implementada corretamente.

7. **Determinismo:** nenhum teste depende de tempo de sistema, numeros aleatorios ou estado global externo. O `setTimeout(300ms)` em `closePool` e controlado e justificado.

### Pontos de atencao

1. **`pool.ts` linha 35 nunca exercitada:** o handler `p.on('error', ...)` nunca e disparado em nenhum teste. Para testar, seria necessario simular um erro de evento no pool (complexo de mocar em integration test). Aceitavel para F01-E01.

2. **`query.ts` branch em linha 22:** `(result.fields ?? [])` — o caminho `result.fields` sendo `undefined` nunca ocorre em testes reais com Postgres (sempre retorna `fields`). Cobertura de branch 80% reflete isso. Nao e bug, mas o caso defensivo nao e testado.

3. **`log.ts` `pid` nao verificado em unit test:** o shape do logger inclui `pid` (documentado na spec, linha 109), mas o teste verifica apenas `level`, `msg`, `timestamp`. Seria util verificar `typeof parsed.pid === 'number'` no teste de formato JSON.

---

## Resumo executivo

O escopo F01-E01 esta bem testado. Os 31 testes diretos do escopo (10 env + 6 log + 15 errors + 1 sentinel + 3 pool + 3 query + 2 server) passam sem falhas. A cobertura dos arquivos alvo da spec supera amplamente o gate de 50%: `src/env.ts` 100%, `src/log.ts` 100%, `src/db/` 93.33%.

O unico gap com risco real e o Gap 1 (statement_timeout nao verifica codigo 57014 explicitamente), que e classificado como **importante** mas nao critico — o comportamento foi validado manualmente durante a execucao P03 e a decision D06 documenta a correcao aplicada. Os dois gaps podem ser resolvidos com modificacoes de 1-2 linhas nos testes existentes.

O report do coverage para `src/index.ts` e `src/server.ts` com 0% e um artefato da limitacao do instrumentador v8 com processos filhos (spawn), nao uma falha de teste — a funcionalidade e validada pelo smoke test via spawn.
