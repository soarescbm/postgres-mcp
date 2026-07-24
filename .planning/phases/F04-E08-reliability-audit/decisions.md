# decisions.md — F04-E08 Reliability Audit

> Herda D01-D77 (F01 + F02 + F03 + F04-E07). Aqui D78-D81 especificas a F04-E08.

## D78 — `log.child(extra)` retorna instancia immutable
- **Opcoes:**
  - (a) Mutar logger pai com `extra`
  - (b) Retornar novo Logger imutavel via closure
- **Escolha:** (b)
- **Justificativa:** garante isolamento entre child loggers; chamadas simultaneas nao conflitam; pattern padrao de structured logging (Pino, Winston)
- **Trade-off:** cada child aloca closure nova — negligivel para volume esperado (1 child por tool call)
- **Reversivel:** sim

## D79 — `requestId` propagado via parametro opcional `context` nos tools
- **Opcoes:**
  - (a) AsyncLocalStorage (node:async_hooks) para contexto implicito
  - (b) Parametro opcional `context: { log: ChildLogger }` nas tools
  - (c) Modificar `ToolDef.handler` para sempre receber `context` (breaking)
- **Escolha:** (b) — parametro opcional, backwards-compatible
- **Justificativa:** AsyncLocalStorage tem overhead nao desprezivel; pattern explicito e mais facil de auditar; tools podem ignorar `context` sem quebrar
- **Trade-off:** tools precisam aceitar parametro `context` para usar; sem isso, log raiz e usado
- **Reversivel:** sim — adicionar AsyncLocalStorage depois e breaking change menor

## D80 — Connection errors com mensagem mascarada (sem leak de credentials)
- **Opcoes:**
  - (a) Mensagem com detalhes para debug
  - (b) Mensagem generica + `pgCode` em `data.pgCode`
- **Escolha:** (b)
- **Justificativa:** cliente MCP autenticado (Claude/Code) tem acesso ao `pgCode` para diagnostico; mensagem detalhada poderia vazar via logging para terceiros ou em prints acidentais
- **Trade-off:** debug menos imediato sem ver host/user — mas `data.pgCode` permite localizar via documentacao Postgres
- **Reversivel:** sim — relaxar mensagem e backwards-compatible

## D81 — 5 codes novos: 2 classes (concurrency + connection)
- **Escolha:**
  - **Concurrency (Class 40):** `40001` serialization_failure, `40P01` deadlock_detected → ambos `CONCURRENCY_ERROR` com mensagem "Conflito de serializacao (retry recomendado)" / "Deadlock detectado"
  - **Connection (Class 08, 28):** `28P01` invalid_password, `28000` invalid_authorization, `08006` connection_failure → todos `DATABASE_CONNECTION_FAILED` com mensagem mascarada
- **Justificativa:** classes Postgres definem semantica; mapping 1-N permite mensagem diferenciada por SQLSTATE original sem proliferar codes semanticos no MCP
- **Reversivel:** sim — separar em codes distintos depois (e.g., `DEADLOCK` vs `SERIALIZATION_FAILURE`) sem breaking

---

## Alternativas descartadas

| Alternativa | Por que descartada |
|---|---|
| `node:async_hooks` AsyncLocalStorage para requestId implicito | Overhead em hot path; complexidade desnecessaria para 1 tool call por vez (stdio MCP nao tem concorrencia interna) |
| Lib externa (Pino, Winston) | `log.ts` atual e ~50 linhas e cobre necessidades; dep desnecessaria |
| Expor stack trace em erros | Risco de leak de info interna; nunca |
| `requestId` em stdout (junto com JSON-RPC) | Quebra contrato MCP — stdout e RESERVADO para JSON-RPC |
| Trace IDs distribuidos (OpenTelemetry) | Out-of-scope v1; v2 considerar para ambiente production |

## Decisoes deferidas (v1.x)

- Spans + traceId distribuidos (OpenTelemetry)
- Metrica/contador por tool call (rate, latency p95/p99)
- Output log para arquivo (em vez de stderr) com rotacao
- Mascaramento de mais campos sensiveis (e.g., `api_key`, `token`, `secret`) — atualmente so URL e password
- Retry automatico em `CONCURRENCY_ERROR` (40001/40P01) — escopo client-side
- Connection pool warmup em startup — atualmente lazy

## Riscos abertos

- **`randomUUID()` em loop tight** — 1 chamada por tool call (max ~10/seg em uso interativo); negligivel
- **Connection error testing flaky** — integration test que tenta conectar a host inexistente pode timeout longo (~30s). Mitigacao: usar `connect_timeout=2` em test URL ou mockar
- **`28P01` test requer Postgres com password real** — Testcontainer cria DB com password fixa; tentar conectar com password errada e facil. Test factivel.
- **Stack trace em `wrapDbError` ainda inclui `err.message` que pode vazar info** — auditar `pg` error messages comuns. Conhecido: `42P01` retorna `relation "x" does not exist` — OK (nome de tabela e info publica para o cliente). Mas `28P01` retorna `password authentication failed for user "x"` — auditar.
