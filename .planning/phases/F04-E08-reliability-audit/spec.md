# spec.md — F04-E08 Reliability Audit

**Phase slug:** `F04-E08-reliability-audit`
**Foco:** auditar + estender `src/log.ts` (FT23) e `src/db/errors.ts` (FT24), ambos ja entregues em fases anteriores. Adicionar `log.child()` API + correlation por requestId; ampliar mapping com 5 SQLSTATE codes faltantes (conexao + concorrencia).
**Features cobertas:** FT23 (Logger amplify), FT24 (Error mapping amplify)
**Entrada:** F01+F02+F03 verificados. `src/log.ts` ja emite JSON em stderr com redaction. `src/db/errors.ts` ja mapeia 10 codes (incluindo `2BP01` adicionado em F03-E06).
**Saida esperada:** `log.child(extra)` API + UUID v4 por tool call propagado via closure; 5 codes adicionados a `wrapDbError` (`40001`, `40P01`, `28P01`, `28000`, `08006`); tests unit + integration novos.

---

## 1. Persona

Engenheiro de observabilidade senior + DBA Postgres com proficiencia em:
- Structured logging com correlation (requestId, traceId) em stderr para servicos stdin/stdout
- Estado imutavel em loggers (`log.child()` retorna novo Logger, nao muta o original)
- SQLSTATE codes Postgres: connection errors (Class 08), authentication (Class 28), serialization (Class 40), constraint (Class 23)
- Padroes de exception mapping sem expor stack traces a clientes externos

Skills ativas: nenhuma adicional alem do que ja esta em `.planning/context/` e CLAUDE.md.

---

## 2. Objective

Entregar **observability mature** em 3 entregaveis verificaveis:

1. `src/log.ts` ganha `log.child(extra: Record<string, unknown>): Logger` que retorna novo Logger emitindo `extra` em todos os logs filhos. `extra` e mergeado com `fields` por chamada (fields override child extras).
2. `src/server.ts` propaga `requestId` UUID v4 por `CallToolRequestSchema` handler — handler interno cria `const childLog = log.child({ requestId: randomUUID() })` e passa para tool handler via parametro opcional `context`. Tools que falham emitem log com requestId associavel ao request original.
3. `src/db/errors.ts` (`wrapDbError`) ganha 5 codes novos:
   - `40001` (serialization_failure) → `CONCURRENCY_ERROR`
   - `40P01` (deadlock_detected) → `CONCURRENCY_ERROR`
   - `28P01` (invalid_password) → `DATABASE_CONNECTION_FAILED` (mensagem mascarada — sem detalhe)
   - `28000` (invalid_authorization) → `DATABASE_CONNECTION_FAILED`
   - `08006` (connection_failure) → `DATABASE_CONNECTION_FAILED`

---

## 3. Inputs

### Entidades modificadas / novas
| Nome | Local | Responsabilidade |
|---|---|---|
| `Logger.child(extra)` | `src/log.ts` (modify) | Novo metodo. Retorna `Logger` immutable; chamadas `info/warn/error` mergeam `extra` antes de `fields`. Pattern: `extra: T` em closure do child; cada chamada `child.info(msg, fields)` -> `emit('info', msg, { ...extra, ...fields })` |
| `Logger` type | `src/log.ts` | Tornar `log` tipado como `Logger` com `info/warn/error/child` |
| `CallToolRequestSchema` handler | `src/server.ts` (modify) | Criar `const requestId = randomUUID(); const reqLog = log.child({ requestId, tool: name })` antes de chamar `tool.handler`. Emitir log no inicio (`tool call start`) e fim (`tool call complete`/`failed`) |
| PG_CODE_MAP extension | `src/db/errors.ts` (modify) | +5 entries: 40001, 40P01, 28P01, 28000, 08006 |
| `SemanticDbCode` extension | `src/db/errors.ts` | + `'CONCURRENCY_ERROR'`, `'DATABASE_CONNECTION_FAILED'` |

### Audit do estado atual (verificar antes de implementar)
| Item | Status esperado | Verificar via |
|---|---|---|
| `log.ts` emite JSON em stderr | ✅ existing | `grep "stderr.write" src/log.ts` |
| `log.ts` redact DATABASE_URL recursivamente | ✅ existing (F01-E01) | `tests/unit/log.test.ts` 3+ tests |
| `log.ts` campos fixos protegidos de override por fields | ✅ existing (F01-E01 fix) | `tests/unit/log.test.ts` |
| Errors mapeia 10 codes atuais | ✅ existing | `grep "PG_CODE_MAP" src/db/errors.ts` |
| `2BP01` mapping recente | ✅ (F03-E06) | mesmo grep |

### Regras invariantes
- `log.child(extra)` e **imutavel** — chamar duas vezes na mesma instancia retorna 2 child loggers independentes
- `extra` do child e mergeado ANTES de `fields` por chamada — fields override extras (e.g., child com `{ requestId: 'abc' }` e chamada `log.info('x', { requestId: 'override' })` resulta em `requestId: 'override'`)
- Redaction de DATABASE_URL aplicado em **todos** os caminhos (root logger + child loggers + fields + extras)
- `requestId` em `server.ts` gerado **antes** de invocar `tool.handler` — propagado para tools via parametro opcional `context: { log: ChildLogger }`. Tools que aceitam `context` usam `context.log.info(...)`; tools que ignoram `context` continuam funcionando (backwards-compatible)
- Connection errors (Class 08, 28) tem mensagem **MASCARADA** — nunca expor password / role / host details a cliente MCP. Exemplo: `'Database connection failed (auth)'` em vez de `'password authentication failed for user "postgres_mcp"'`
- `pgCode` preservado em `data.pgCode` para debugging (ja existing pattern)

### Output: shape do log com requestId
```json
{
  "timestamp": "2026-05-28T12:34:56.789Z",
  "level": "info",
  "msg": "tool call complete",
  "requestId": "550e8400-e29b-41d4-a716-446655440000",
  "tool": "insert_row",
  "durationMs": 12
}
```

---

## 4. Output Format

### Estrutura adicionada
```
src/
├── log.ts                  # MODIFY: + child(), + Logger type
├── server.ts               # MODIFY: + requestId UUID v4 por tool call + log de start/complete
└── db/
    └── errors.ts           # MODIFY: + 5 codes (40001, 40P01, 28P01, 28000, 08006) + 2 semantic codes

tests/
├── unit/
│   ├── log.test.ts         # MODIFY: + 4 tests para child()
│   └── errors.test.ts      # MODIFY: + 5 tests para codes novos
└── integration/
    └── db/
        └── connection-errors.test.ts  # NEW: triggers 28P01 (senha errada), 08006 (host inalcancavel) opcional
```

### Convencoes
- `Logger` interface em `src/log.ts`: `{ info: ..., warn: ..., error: ..., child: ... }`
- `log` continua sendo singleton root; `child` sempre cria nova instancia
- `requestId` formato UUID v4 (`randomUUID()` de `crypto`)
- Mensagens de connection error em PT-BR mascaradas: "Falha de autenticacao com o banco de dados", "Falha de conexao com o banco de dados"
- Mensagens de concurrency em PT-BR: "Conflito de serializacao (retry recomendado)", "Deadlock detectado"

---

## 5. Quality Criteria

### Build & lint
- [ ] `npm run typecheck` zero erros
- [ ] `npm run lint` zero warnings

### Unit tests
- [ ] `tests/unit/log.test.ts` +4 tests para `child()`:
  - `child({foo:1}).info('msg')` emite log com `foo:1`
  - `child({foo:1}).child({bar:2}).info('msg')` emite log com **ambos** `foo:1, bar:2`
  - `child({foo:1}).info('msg', {foo:2})` emite log com `foo:2` (override por fields)
  - `child({DATABASE_URL: 'postgres://...'}).info('msg')` redacta a URL no extra
- [ ] `tests/unit/errors.test.ts` +5 tests, um por code novo (`40001`, `40P01`, `28P01`, `28000`, `08006`) — verificar `data.code` semantic + `data.pgCode` original + mensagem mascarada (para connection errors)

### Integration tests
- [ ] `tests/integration/db/connection-errors.test.ts` (NEW, opcional mas recomendado):
  - Tenta conectar com `DATABASE_URL` com senha errada — espera `McpError` com `data.code === 'DATABASE_CONNECTION_FAILED'` e `pgCode === '28P01'`
  - Tenta conectar com host inalcancavel (`postgres://x:y@nonexistent.invalid:5432/db`) — espera mensagem mascarada
- [ ] `tests/integration/server.test.ts` (MODIFY): adicionar test que faz spawn + `tools/call`; capturar stderr; verificar que log de "tool call complete" inclui `requestId` UUID v4 valido

### Verificacao funcional
- [ ] `log.child({ requestId }).info('test')` emite linha JSON em stderr com `requestId` presente
- [ ] `tools/call insert_row {...}` gera no stderr 2 logs: `tool call start` + `tool call complete` com mesmo `requestId`
- [ ] Senha errada em `DATABASE_URL` produz erro mascarado (sem leak de credentials)

---

## 6. Stop Conditions (minimo 5)

1. **`child()` muta o logger pai** — invariante imutabilidade quebrada. Parar e revisar closure.
2. **Redaction de `DATABASE_URL` falha em `extra` ou `fields`** — vazamento de credentials. STOP critical.
3. **Connection error expoe `password=`, `role=`, ou usuario no message** — leak de seguranca. Parar e mascarar.
4. **`requestId` propagado para tool handler com tipo errado** — TS strict deve pegar; se runtime mostrar `undefined`, falha de implementacao.
5. **Adicionar code novo quebra mapping de codes existentes** — regressao em `wrapDbError`. Tests existentes devem continuar verdes (especialmente `42P01` `TABLE_NOT_FOUND`, `57014` `QUERY_TIMEOUT`, `23xxx` `CONSTRAINT_VIOLATION`, `2BP01`).
6. **Sem regredir invariantes de F01-E01**: stdout 100% JSON-RPC; logs JSON apenas em stderr.

---

## 7. Prohibitions

### Especificas a F04-E08
- ❌ Expor password, role, ou DATABASE_URL completo em mensagens de connection errors
- ❌ `requestId` em stdout — apenas stderr
- ❌ Mutar `log` root quando criar child
- ❌ `console.log` em runtime (heranca)
- ❌ Adicionar dependencia externa para UUID — usar `node:crypto.randomUUID()` (Node 14.17+)

### Globais (heranca)
- ❌ Default exports, `as any` sem reason

---

## 8. Definition of Done

```bash
npm ci
npm run typecheck                          # zero
npm run lint                               # zero

npm run test:unit -- --run                 # verde com +9 tests novos (4 child + 5 codes)

PG_VERSION=16 npm run test:integration -- --run --no-file-parallelism
# inclui connection-errors.test.ts (opcional, 2 tests) + server.test.ts amended com requestId check
```

### Smoke functional manual
```bash
docker compose up -d
docker compose exec -T postgres psql -U postgres_mcp -d postgres_mcp_dev < scripts/seed.sql
set -a; source .env; set +a

# Spawn server e capturar stderr
node dist/index.js 2> /tmp/mcp-stderr.log &
PID=$!
sleep 0.5

# Enviar tools/call
echo '{"jsonrpc":"2.0","method":"tools/call","params":{"name":"list_schemas","arguments":{}},"id":1}' | node dist/index.js > /dev/null 2> /tmp/mcp-stderr.log

# Verificar requestId no stderr
grep '"requestId"' /tmp/mcp-stderr.log  # deve retornar 2+ linhas (start + complete) com mesmo UUID
grep '"DATABASE_URL"' /tmp/mcp-stderr.log  # deve retornar 0 linhas (nao vaza)

docker compose down
```

### Definition of test real
- Log com `requestId` correlato entre `tool call start` e `tool call complete`/`failed`
- Connection error nao vaza credentials (grep nao acha `password`, `role=`, ou URL completa no stderr)
- 5 codes novos mapeados e testados com erros reais (ou mocked com `mockResolvedValueOnce` para casos hard-to-trigger como deadlock)

---

## Notas

- F04-E08 e cross-cutting — toca log, server, errors, mas nao adiciona tools nem features de usuario
- Cobertura ja em 100% nos modulos relevantes — manter
- F04-E08 nao depende de E07; podem rodar em paralelo
- Pos-F04-E08, todas as tools recebem `requestId` automatico — tracing end-to-end fica disponivel sem alterar tools individuais
- Connection errors triggered em integration test podem ser flaky (host nao resolve, etc) — usar mocking onde possivel
