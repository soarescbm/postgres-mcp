# Plan 04 — MCP Server + Entry + Lifecycle + Smoke Test

**Wave:** W3 (paralelo com P03; depende de P02 para `closePool` + `log`)
**Feature(s) cobertas:** FT02 (server entry, registry, handlers, signal handling)
**Spec sections:** §3 (Server, ToolRegistry, handlers, regras stdout/SIGINT); §5 (smoke MCP); §6 (stops: stdout pollution, pool nao encerra); §7 (no `console.log`, no default export); §8 (DoD: smoke + SIGINT)
**Decisoes aplicadas:** D07 (barrel `tools/index.ts`), D08 (Zod schemas — preparar tipo, sem aplicar ainda em E01), D14 (versoes), D02 (ESM extensoes `.js` em imports)
**Dependencias:** P02 (`closePool`, `log`, `loadEnv`)
**Saidas que E02 + E03 consomem:** `tools/index.ts` para registrar novas tools; `createServer()` para o entry

## Required Context
- `.planning/phases/F01-E01-foundation/spec.md` — §3, §5, §6, §7, §8
- `.planning/phases/F01-E01-foundation/decisions.md` — D02, D07, D08, D14
- `.planning/context/domain.md` — protocolo MCP, shape `tools/list`, `tools/call`, content blocks
- `.planning/context/stack.md` — exemplo minimo de `Server` + `StdioServerTransport`
- `.planning/context/pitfalls.md` — item 1 (stdout pollution), item 2 (pool nao encerra em SIGINT/SIGTERM)

---

## T04-1 — Tipos compartilhados + tools registry

**Files (3):** `src/types.ts`, `src/tools/registry.ts`, `src/tools/index.ts`

**Actions (3):**
1. `src/types.ts`: tipo `ToolDef = { name: string; description: string; inputSchema: Record<string, unknown>; handler: (args: unknown) => Promise<unknown> }`. Helper `defineTool(def: ToolDef): ToolDef` (identidade tipada — facilita autocompletion futura)
2. `src/tools/registry.ts`: re-exporta `ToolDef` e `defineTool` (placeholder para utilitarios futuros, ex.: gerar `inputSchema` a partir de Zod via `zod-to-json-schema`)
3. `src/tools/index.ts`: `export const tools: ToolDef[] = []`. Pattern para E02/E03: `import { tool as listSchemas } from './list-schemas.js'` e `[...listSchemas]` no array

**Acceptance:**
- [ ] `tsc --noEmit` exit 0
- [ ] `tools` exportado como array vazio mutavel-no-fonte; tests de tipo verificam shape

---

## T04-2 — MCP Server + handlers + start/stop

**Files (1):** `src/server.ts`

**Actions (5):**
1. Imports: `Server` (de `@modelcontextprotocol/sdk/server/index.js`), `StdioServerTransport` (`/server/stdio.js`), schemas `ListToolsRequestSchema` + `CallToolRequestSchema` + `McpError` + `ErrorCode` (`/types.js`). Imports relativos do projeto com `.js` extension (ESM/NodeNext)
2. `createServer()` retorna `{ start(): Promise<void>, stop(): Promise<void> }`. Server criado com `{ name: 'postgres-mcp', version }` (versao lida via `import { readFileSync } from 'node:fs'` + `JSON.parse` de `package.json` para evitar `--experimental-import-meta-resolve`)
3. Handler `ListToolsRequestSchema`: retorna `{ tools: tools.map(t => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })) }`
4. Handler `CallToolRequestSchema`: busca tool pelo `request.params.name` em `tools`; ausente -> `throw new McpError(ErrorCode.MethodNotFound, \`Tool not found: ${request.params.name}\`)`; encontrado -> `const result = await tool.handler(request.params.arguments); return { content: [{ type: 'text', text: JSON.stringify(result) }] }`. Captura erro: se `McpError`, propaga; senao envolve em `new McpError(ErrorCode.InternalError, err.message)` com log
5. `start()`: instancia `transport = new StdioServerTransport()`, `await server.connect(transport)`, `log.info('server started', { pid: process.pid, version })`. `stop()`: `await server.close()`, `await closePool()`, `log.info('server stopped')`. Idempotente

**Acceptance:**
- [ ] `npm run typecheck` exit 0
- [ ] `npm run lint` exit 0 (sem `console.log`)
- [ ] Build (`npm run build`) gera `dist/server.js` com ESM

---

## T04-3 — Entry + signal handling + smoke integration test

**Files (2):** `src/index.ts`, `tests/integration/server.test.ts`

**Actions (4):**
1. `src/index.ts`: top-level async IIFE; `try { loadEnv() } catch (err) { log.error('env error', { err }); process.exit(1) }`; `const server = createServer()`; `await server.start()`; registrar `process.on('SIGINT', shutdown)` e `process.on('SIGTERM', shutdown)`. `shutdown` (chamado uma vez via flag `shuttingDown`): tenta `await server.stop()` com timeout 5s (race contra `setTimeout(reject)`); ao final `process.exit(0)` ou `process.exit(1)` se timeout
2. `npm run build` deve produzir `dist/index.js` executavel com `node dist/index.js`
3. `tests/integration/server.test.ts`:
   - **Test stdout pollution (STOP §6 #1):** `spawn('node', ['dist/index.js'])` com `env.DATABASE_URL` apontando para Testcontainer (ou um mock URL invalido + setting `STATEMENT_TIMEOUT_MS` para falhar — mas precisamos do server up, entao usar `startPg`); enviar via stdin `'{"jsonrpc":"2.0","method":"tools/list","id":1}\n'`; coletar stdout; verificar (a) primeira linha de stdout e JSON-RPC valido contendo `result.tools === []` e `id === 1`; (b) cada linha de stdout, se parsed, e objeto JSON-RPC valido (nada de log misturado); (c) stderr tem ao menos 1 linha com `level: 'info'` e `msg: 'server started'`
   - **Test SIGINT (DoD):** mesmo spawn; apos 500ms `child.kill('SIGINT')`; aguardar `exit`; verificar `exitCode === 0` em <2000ms total
4. Adicionar comando manual no README/comentario: `{ printf '%s\n' '{"jsonrpc":"2.0","method":"tools/list","id":1}'; sleep 0.5; } | timeout 3 node dist/index.js`

**Acceptance:**
- [ ] Smoke do DoD passa: stdin -> stdout JSON-RPC valido com `tools: []`
- [ ] SIGINT encerra em <2s com exit 0
- [ ] Stdout do test: zero linhas que nao sejam JSON-RPC

---

## Stop conditions herdadas (spec §6)
- Se test de stdout pollution detectar leak, auditar todos os `console.*` no codigo; conferir que nenhuma dep do SDK escreve em stdout fora do protocolo. Investigar com `node --inspect` se necessario
- Se SIGINT nao encerrar em 2s, investigar pool: `closePool()` provavelmente nao esta sendo aguardado (pool tem handles abertos -> event loop nao encerra)
- Se `import { readFileSync }` para ler `package.json` em ESM causar problema de `__dirname`, usar `import.meta.url` + `fileURLToPath`
