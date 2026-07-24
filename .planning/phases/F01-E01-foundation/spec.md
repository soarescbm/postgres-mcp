# spec.md — F01-E01 Project Foundation

**Phase slug:** `F01-E01-foundation`
**Foco:** bootstrap TS + servidor MCP stdio + pool Postgres com lifecycle
**Features cobertas:** FT01 (toolchain), FT02 (MCP server entry), FT03 (pool de conexoes)
**Entrada:** PRD aprovado + Roadmap + Discovery (`.planning/context/`)
**Saida esperada:** servidor MCP responde a `tools/list` (lista vazia), pool conecta em Postgres real via Testcontainers, lifecycle SIGINT/SIGTERM funciona

---

## 1. Persona

Engenheiro TypeScript senior, confortavel com:
- Node 20+ ESM (NodeNext)
- Protocolo MCP (JSON-RPC 2.0 sobre stdio) e o SDK `@modelcontextprotocol/sdk`
- `pg` (node-postgres) e operacao de Postgres (catalog, types, pool tuning)
- Test-driven com `vitest` + `@testcontainers/postgresql`
- Strictness alta: `tsconfig` strict + `eslint` flat config + Prettier

Skills ativas: nenhuma especifica para este epic alem do que ja esta em `CLAUDE.md` + `.planning/context/`.

---

## 2. Objective

Entregar o **esqueleto operacional** do postgres-mcp em 3 entregaveis verificaveis:

1. `npm run build && node dist/index.js` inicia o servidor MCP em stdio, responde a `tools/list` com lista vazia, encerra graciosamente em SIGINT (<2s).
2. Pool Postgres (`pg.Pool`) conecta usando `DATABASE_URL`, aplica `statement_timeout=10000ms` em todo client novo, e encerra com `pool.end()` no shutdown — verificado via integration test contra Postgres real.
3. Testcontainers Postgres 16 sobe em <15s; integration test confirma `SELECT 1` round-trip atraves do pool e que `closePool()` libera as conexoes (verificavel com `SELECT count(*) FROM pg_stat_activity WHERE application_name = 'postgres-mcp'`).

---

## 3. Inputs

### Entidades
| Nome | Local | Responsabilidade |
|---|---|---|
| `Server` | `src/server.ts` | Cria `Server` do SDK; registra handlers de `ListToolsRequestSchema` e `CallToolRequestSchema`; expoe `start()` e `stop()` |
| `ToolDef` / registry | `src/tools/registry.ts` + `src/tools/index.ts` | Tipo `ToolDef` (`{ name, description, inputSchema, handler }`). `index.ts` agrega como `tools: ToolDef[]`. Vazio em F01-E01 |
| `Pool` | `src/db/pool.ts` | Singleton `pg.Pool` com lazy init via `getPool()` e shutdown via `closePool()` |
| `query` | `src/db/query.ts` | Helper `query<T>(sql, params)` retornando `{ rows, rowCount }`; nunca aceita concat de string |
| `wrapDbError` | `src/db/errors.ts` (stub) | Placeholder de mapeamento `pg.Error -> McpError`; mapping completo em FT24/F04 |
| `log` | `src/log.ts` | Stub logger (`log.info/warn/error`) escrevendo JSON em stderr — API estavel; FT23/F04 substitui implementacao |
| `env` | `src/env.ts` | Parser de `DATABASE_URL` (obrigatoria), `POOL_MAX` (default 5), `STATEMENT_TIMEOUT_MS` (default 10000) |
| `startPg` | `tests/helpers/postgres.ts` | Helper Testcontainers — `startPg(version?)` retorna `{ url, stop }` |

### Endpoints MCP (handlers)
| Schema | Handler |
|---|---|
| `ListToolsRequestSchema` | Retorna `{ tools: registry }` — vazio em F01-E01 |
| `CallToolRequestSchema` | Busca tool no registry pelo nome; nao encontrado -> `McpError({ code: ErrorCode.MethodNotFound })`; achado -> `handler(args)` |

### Regras invariantes
- `DATABASE_URL` obrigatoria; ausente -> `log.error` em stderr + `process.exit(1)` antes de `server.start()`
- `console.log` proibido em codigo runtime (eslint `no-console` exceto `warn`/`error`)
- Saida do protocolo MCP via `StdioServerTransport` (stdout); qualquer log humano vai por `log` (stderr)
- SIGINT/SIGTERM -> `server.stop()` -> `closePool()` em <2s; depois `process.exit(0)`
- Em `closePool()`, aguardar pelo menos uma vez `pool.end()` antes de sair

---

## 4. Output Format

### Estrutura final do epic
```
postgres-mcp/
├── src/
│   ├── index.ts             # Entry: bootstrap + signal handling
│   ├── server.ts            # MCP Server + handlers
│   ├── env.ts               # env vars parsing
│   ├── log.ts               # Stub logger (JSON em stderr)
│   ├── types.ts             # Tipos compartilhados
│   ├── db/
│   │   ├── pool.ts          # getPool / closePool
│   │   ├── query.ts         # query<T>
│   │   └── errors.ts        # wrapDbError (stub)
│   └── tools/
│       ├── index.ts         # Barrel — exporta tools[] (vazio agora)
│       └── registry.ts      # Tipo ToolDef
├── tests/
│   ├── helpers/
│   │   └── postgres.ts      # Testcontainers helper
│   ├── unit/
│   │   ├── env.test.ts
│   │   └── log.test.ts
│   └── integration/
│       └── db/
│           ├── pool.test.ts
│           └── query.test.ts
├── package.json
├── tsconfig.json
├── eslint.config.js
├── .prettierrc
├── .editorconfig
├── .gitignore
├── .env.example
└── vitest.config.ts
```

### Convencoes de export
- Tudo nominal (`export const`, `export function`) — **sem `default exports`**
- Tipos compartilhados em `types.ts`; locais inline
- Async sempre `Promise<T>` explicito
- Imports relativos com extensao `.js` (requerimento ESM/NodeNext)

### Logger output shape (stderr, uma linha por evento)
```json
{ "timestamp": "2026-05-17T12:34:56.789Z", "level": "info", "msg": "server started", "pid": 1234 }
```

---

## 5. Quality Criteria

### Build & lint (gates obrigatorios)
- [ ] `npm run typecheck` (= `tsc --noEmit`) — zero erros
- [ ] `npm run lint` (eslint flat) — zero warnings, zero errors
- [ ] `npm run build` — `dist/` gerado com ESM JS, sem erros

### Testes (gates obrigatorios)
- [ ] `npm run test` (vitest) — verde
- [ ] Cobertura: `src/db/` + `src/env.ts` + `src/log.ts` >= 50%
- [ ] Integration test cobre:
  - conexao em Postgres real via Testcontainers (`SELECT 1` round-trip)
  - `statement_timeout` aplicado (query simulada de timeout retorna erro `57014`)
  - `closePool()` libera conexoes (sem queries em `pg_stat_activity` apos shutdown)
- [ ] Unit test cobre:
  - `env.ts` falha com `DATABASE_URL` ausente
  - `env.ts` aplica defaults para `POOL_MAX` e `STATEMENT_TIMEOUT_MS`
  - `log.ts` escreve JSON em stderr; nao escreve em stdout

### Smoke MCP (verificavel manualmente)
- [ ] `node dist/index.js` + stdin `{"jsonrpc":"2.0","method":"tools/list","id":1}` retorna `{"jsonrpc":"2.0","result":{"tools":[]},"id":1}` em stdout
- [ ] SIGINT em processo rodando -> exit 0 em <2s; log de shutdown em stderr

---

## 6. Stop Conditions (minimo 5)

1. **stdout pollution** — qualquer leak (console.log esquecido, debug print) em stdout que nao seja resposta JSON-RPC do SDK -> parar. Adicionar test em `tests/integration/server.test.ts` que captura stdout e falha se aparecer linha que nao seja JSON valido.
2. **statement_timeout nao aplica** — se o integration test de timeout nao receber erro `57014` para uma query intencionalmente longa (`SELECT pg_sleep(15)`) com timeout 10s -> parar e revisar `pool.on('connect')`.
3. **Pool nao encerra em SIGINT** — se SIGINT nao terminar processo em <5s, ou `pg_stat_activity` ainda mostrar conexoes ativas apos shutdown -> parar.
4. **Tipo `any` em runtime** — `tsc` strict ja garante; se o codigo precisar de `// @ts-expect-error` ou `as any`, exige comentario `// reason: <causa>` justificando.
5. **Cobertura abaixo de 50%** — `vitest --coverage` reportando <50% em qualquer um de `src/db/`, `src/env.ts`, `src/log.ts` -> parar e ampliar testes antes de marcar feature como done.
6. **`DATABASE_URL` vaza em log** — test em `tests/unit/log.test.ts` precisa verificar que `DATABASE_URL` completa nunca aparece em saidas de erro (regex contra a string de URL completa).

---

## 7. Prohibitions

### Especificas a F01-E01
- ❌ `console.log` em codigo runtime (apenas `console.error` ou via `log` para mensagens pre-init)
- ❌ Concatenacao de string SQL — apenas `query(sql, params)` com `$1`, `$2`
- ❌ Hardcoded credenciais ou hostnames de DB
- ❌ Default exports
- ❌ `// @ts-ignore` ou `as any` sem comentario `// reason: ...`
- ❌ Importar do `dist/` em outro `src/*`
- ❌ Conectar ao Postgres em testes unit (use mocks ou diferentes test files)

### Globais (do `CLAUDE.md` / repo)
- ❌ Ler `.env` em codigo de runtime — runtime le `process.env`; `.env.example` documenta variaveis
- ❌ Commitar `.env*` (em `.gitignore`)
- ❌ Logar `DATABASE_URL` completa — sanitizar (host + db apenas)

---

## 8. Definition of Done

Comandos abaixo passam num ambiente com Docker rodando:

```bash
npm ci
npm run typecheck                                # zero erros
npm run lint                                     # zero warnings
npm run build                                    # dist/ gerado

# Unit tests
npm run test:unit -- --coverage                  # verde + cobertura >=50%

# Smoke MCP (sem Postgres)
{
  printf '%s\n' '{"jsonrpc":"2.0","method":"tools/list","id":1}'
  sleep 0.5
} | timeout 3 node dist/index.js

# Integration tests com Postgres real
PG_VERSION=16 npm run test:integration

# Boot completo + SIGINT
node dist/index.js &
PID=$!
sleep 1
kill -INT $PID
wait $PID  # exit 0 esperado em <2s
```

Resultados esperados:
1. Lint e typecheck retornam zero
2. Unit tests verdes; cobertura `src/db/` + `src/env.ts` + `src/log.ts` >=50%
3. Smoke MCP retorna `{"jsonrpc":"2.0","result":{"tools":[]},"id":1}` em stdout
4. Integration tests verdes em <30s total
5. Processo encerra com exit 0 apos SIGINT em <2s
6. Nenhuma string `DATABASE_URL` completa em saidas do test
