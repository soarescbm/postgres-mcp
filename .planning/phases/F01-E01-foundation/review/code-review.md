# Code Review — F01-E01 Foundation

**Revisor:** agent-code-reviewer
**Data:** 2026-05-17
**Arquivos revisados:** 22 (src + tests em escopo F01-E01)

---

## Veredicto

**CHANGES REQUESTED**

Nenhum finding critico ou de segurança bloqueia o merge. Dois findings de media severidade devem ser corrigidos antes de promover para producao (ou antes de F01-E02 ser concluido, dado que `src/tools/index.ts` ja foi atualizado). Os demais sao recomendacoes nao-bloqueantes.

---

## Resumo

- **Criticos:** 0
- **Altos:** 0
- **Medios:** 3
- **Baixos:** 3

---

## Findings

### [MEDIUM] State drift — `src/tools/index.ts` e `tests/integration/server.test.ts` divergem do escopo F01-E01

**Arquivo:** `src/tools/index.ts:1-17` e `tests/integration/server.test.ts:5-12, 71, 116-118`

**Descricao:**
O `04-summary.md` documenta que `src/tools/index.ts` foi entregue como `tools: ToolDef[] = []` (vazio, para ser populado em F01-E02). O arquivo atual ja tem 6 tools importadas de F01-E02. O `server.test.ts`, que e um arquivo de escopo F01-E01, espera explicitamente 6 tools (`expect(response?.result?.tools.length).toBe(6)`) e lista os nomes de F01-E02.

Isso nao e um bug de runtime, mas e um desvio nao documentado em `04-summary.md`: o resumo de execucao do F01-E01 diz que o arquivo foi criado como vazio, o estado atual nao corresponde e o teste nao valida o contrato original da fase (lista vazia). A discrepancia dificulta a rastreabilidade de qual fase entregou o que.

**Sugestao de correcao:**
Adicionar uma nota de rodape no `04-summary.md` registrando o desvio: "tools/index.ts e server.test.ts foram atualizados retroativamente por F01-E02; o contrato original (lista vazia) foi superado pelo estado atual." Ou — preferivel — incluir o registro no execution summary de F01-E02.

---

### [MEDIUM] `parsePositiveInt` aceita notacao cientifica que produz string invalida no options do Postgres

**Arquivo:** `src/env.ts:12-13`

**Descricao:**
`parsePositiveInt` usa `Number(raw)` + `Number.isInteger(n) && n > 0`. Para entradas como `'1e21'`, `Number('1e21')` retorna `1e+21` (que passa no check `isInteger`) e `n.toString()` produz `"1e+21"`. O `PoolConfig.options` resultante seria `"-c statement_timeout=1e+21"` — uma string que o Postgres rejeita com erro de sintaxe no startup da conexao.

O problema e que `Number.isInteger` nao garante que `toString()` produza decimal puro; para valores >= 1e21, JS usa notacao cientifica. Qualquer configuracao `STATEMENT_TIMEOUT_MS` ou `POOL_MAX` com valor acima de 1e21 causaria falha silenciosa de conexao com mensagem crip tica.

Na pratica, nenhum operador usaria `STATEMENT_TIMEOUT_MS=1e21`, mas a validacao deveria ser defensiva.

**Sugestao de correcao:**
```typescript
// Em parsePositiveInt, adicionar apos a validacao existente:
if (!Number.isFinite(n) || n > Number.MAX_SAFE_INTEGER) {
  throw new Error(`${name} must be a safe integer, got: ${raw}`);
}
```
Ou usar `parseInt(raw, 10)` e comparar com `String(parseInt(raw, 10)) === raw.trim()` para rejeitar notacao nao-decimal.

---

### [MEDIUM] Campo `level` (e outros campos fixos) pode ser sobrescrito por campos do caller em `log.ts`

**Arquivo:** `src/log.ts:44-48`

**Descricao:**
O loop `for (const [k, v] of Object.entries(sanitizedFields)) { payload[k] = v; }` escreve campos extras diretamente sobre `payload`, que ja contem `{ timestamp, level, msg }`. Se um caller passar `fields = { level: 'critical' }` ou `fields = { timestamp: null }`, os campos padrao sao silenciosamente sobrescritos, corrompendo o formato de log.

Exemplo:
```typescript
log.info('ok', { level: 'error' });
// Produce: { timestamp: "...", level: "error", msg: "ok" }
// O nivel real ("info") e perdido
```

Nao e um problema de seguranca, mas e um risco de observabilidade: logs com `level: error` erroneo passariam por alertas de producao. A restricao e maior quando fields vem de erros externos (por exemplo, um objeto pg.Error com campo `level`).

**Sugestao de correcao:**
Garantir que os campos fixos nao sejam sobrescritos:
```typescript
const payload: Record<string, unknown> = { ...sanitizedFields };
// Sobreescrever APOS o spread para garantir que campos fixos vencem:
payload.timestamp = new Date().toISOString();
payload.level = level;
payload.msg = sanitizedMsg;
```

---

### [LOW] `closePool` integration test nao garante que `before > 0`

**Arquivo:** `tests/integration/db/pool.test.ts:55-57`

**Descricao:**
O teste "closePool releases connections" afirma apenas `expect(after).toBeLessThan(before)`. Se `before` for 0 (improvavel mas possivel se o pool fechou conexoes ociosas antes da inspecao), o teste falha com mensagem enganosa. A intencao e: "antes do closePool havia conexoes; depois nao ha".

**Sugestao de correcao:**
Adicionar `expect(before).toBeGreaterThan(0)` antes da chamada a `closePool()` para documentar a precondition do teste.

---

### [LOW] Timeout de shutdown forcado (5s) diverge da garantia documentada no spec (<2s)

**Arquivo:** `src/index.ts:25`

**Descricao:**
A spec §3 e §8 exigem shutdown gracioso em <2s. O test valida `elapsed < 2000`. O `setTimeout` de forcado esta em 5000ms — o que significa que se o shutdown gracioso falhar, o processo pode ficar pendurado por ate 5s antes de `process.exit(1)`. Nao e um bug de producao (o caminho normal e <2s), mas a divergencia entre o contrato visivel (5s) e o requisito (2s) pode causar confusao em diagnosticos.

**Sugestao de correcao:**
Reduzir o force timeout para 2500ms ou adicionar comentario explicando que 5s e o limite maximo de safety net para shutdown travado, nao o SLA de shutdown gracioso.

---

### [LOW] `.env.example` usa database name que parece dado real (`esuas`)

**Arquivo:** `.env.example:2`

**Descricao:**
`DATABASE_URL=postgresql://root:root@localhost:4000/esuas` — o nome `esuas` parece um database de ambiente especifico (nao e um placeholder obvio como `mydb` ou `postgres_mcp_test`). Se este arquivo for usado como template por novos contribuidores, pode causar confusao. Credentials (`root:root`) sao aceitaveis como exemplo, mas o nome do banco sugere um ambiente real.

**Sugestao de correcao:**
Substituir por `DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres_mcp_dev` para deixar claro que e um placeholder.

---

## Pontos Positivos

- **Nenhum `console.log` em runtime** — regra do ESLint `no-console` configurada e codigo 100% conforme. Zero ocorrencias em toda a `src/`.

- **Zero default exports em `src/`** — regra `no-restricted-syntax: ExportDefaultDeclaration` ativa; override correto para config files (`*.config.{js,ts}`). Decisao D02/D15 seguida com rigor.

- **`DATABASE_URL` nunca vaza em logs** — redaction recursiva em `log.ts` cobre strings, objetos aninhados, arrays e mensagens de erro. Testes unitarios validam todos os casos. Decisao D09 bem executada.

- **Lazy singleton `getPool()` com `closePool()` correto** — `pool = undefined` antes de `await p.end()` previne race condition de double-close. Decisao D05 implementada corretamente.

- **`statement_timeout` via `PoolConfig.options`** — migracao de `pool.on('connect')` para `options: '-c statement_timeout=...'` (D06 revisado) resolve corretamente o erro 42601 e o deprecation warning do pg@8. Comentario inline no `pool.ts` documenta o WHY com clareza exemplar.

- **Todos os imports relativos com extensao `.js`** — conformidade 100% com NodeNext/ESM. Zero violacoes encontradas em `src/` e `tests/`.

- **`wrapDbError` nao vaza stack traces** — mapeamento de 9 SQLSTATE codes centralizado; mensagens de erro sao semanticas; test `errors.test.ts:87-93` valida ausencia de stack. Decisao D10 bem executada.

- **Shutdown duplo-seguro** — `shuttingDown` flag em `index.ts:16-18` previne chamadas multiplas de shutdown em caso de sinais duplicados.

- **Smoke test via subprocess** — `server.test.ts` valida o caminho real (`dist/index.js` via spawn), incluindo: JSON-RPC valido em stdout, nenhuma linha nao-JSON, SIGINT com exit 0 em <2s. Abordagem mais robusta do que unit-mocking do SDK.

- **Type safety de `query.ts`** — `T extends QueryResultRow = QueryResultRow` com constraint correta para `pg.Pool.query<T>`. `rowCount ?? 0` trata o nullable corretamente. `ReadonlyArray<unknown>` para params e mais defensivo que `unknown[]`.

---

## Recomendacoes Nao-Bloqueantes

- **`parsePositiveInt`: considerar `parseInt(raw, 10)` com strict check** — rejeitaria `1e5`, `1.5e3`, espacos internos e outros formatos nao-decimais explicitamente, tornando a validacao mais clara e facil de testar.

- **`log.test.ts` — adicionar teste negativo de full-URL no output total** — a spec §6 stop-condition 6 menciona "regex contra a string de URL completa". O atual cobre patterns `postgresql://...` em campos especificos. Um teste adicional poderia capturar todo o stderr e verificar que a URL de conexao completa (usuario:senha@host) nao aparece em nenhuma linha ao logar um erro de conexao realista.

- **`server.test.ts` — segundo teste faz `child.kill('SIGINT')` sem medir elapsed** — o teste `tools/call list_schemas` (linha 154) encerra o processo sem verificar o tempo de shutdown. Considerando que o SIGINT timing e um requisito de spec, e recomendavel adicionar a mesma verificacao de `elapsed < 2000` neste teste.

- **`pool.ts` — o `setTypeParser(20, ...)` e executado como side effect de modulo** — qualquer import de `pool.ts` altera o parser global de `pg`. Em producao nao e problema, mas em tests que importam `pool.ts` indiretamente (inclusive via `query.ts`), o parser global e alterado. Documentar esse comportamento com um comentario ou mover para `getPool()`.
