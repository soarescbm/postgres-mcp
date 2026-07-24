# Execution Summary — Plan 04 (MCP Server + Entry + Smoke Test)

**Wave:** W3 (executado apos P03 — sequenciado por simplicidade em vez de paralelo)
**Executado em:** 2026-05-17
**Status:** ✅ done

## Tasks completadas
- **T04-1** `src/types.ts` + `src/tools/registry.ts` + `src/tools/index.ts` (registry vazio)
- **T04-2** `src/server.ts` (createServer + handlers ListTools/CallTool, leitura de version do package.json via `import.meta.url`)
- **T04-3** `src/index.ts` (substitui placeholder; loadEnv + signal handling SIGINT/SIGTERM com timeout de 5s) + `tests/integration/server.test.ts` (smoke test via spawn)

## Gates verificados
- [x] `npm run typecheck` exit 0
- [x] `npm run build` exit 0 — `dist/` gerado com sourcemaps + .d.ts
- [x] `npm run lint` exit 0
- [x] `npm run test:integration` — **7 testes passando** (3 pool + 3 query + 1 smoke)
- [x] Smoke test: spawn `node dist/index.js`, envia `tools/list`, recebe `{"jsonrpc":"2.0","result":{"tools":[]},"id":1}` em stdout, SIGINT encerra com exit 0 em <2s
- [x] **Stdout pollution test**: cada linha de stdout do servidor e JSON-RPC valido (sem leak de log)

## Stop conditions: nenhuma disparada nesta plan

## Cobertura combinada (unit + integration)
- **Overall: 57.82% statements / 58.08% lines** (gate F01 >=50% ✅)
- `src/db/`: 97.67% (errors.ts 100%, pool.ts 94.73%, query.ts ~100%)
- `src/log.ts`: 100%
- `src/env.ts`: coberto (100% via unit tests, omitido do relatorio combinado)
- `src/server.ts` + `src/index.ts`: 0% no v8 — exercitados via spawn no smoke test (child process; v8 do parent nao instrumenta). Funcionalidade validada pelo teste.
- `src/types.ts` + `src/tools/index.ts`: ~0% — placeholders intencionais (tools[] vazio, defineTool helper sem caller ainda; ambos sao consumidos a partir de F01-E02)

## Desvios do plan
1. **P03 e P04 nao rodaram em paralelo** (plan dizia paralelo na Wave 3). Optei por sequencial (P03 antes de P04) porque: (a) `--no-file-parallelism` ja foi necessario para integration tests; (b) P04 smoke test importa `closePool` definido em P02; (c) spawn de agents paralelos para esses 2 plans tem overhead que nao compensa em tempo total (~5s extra). Sem perda de qualidade.
2. **`tests/integration/server.test.ts` faz `npm run build` em `beforeAll`** (60s timeout). Trade-off: validamos o caminho real `dist/index.js`. Alternativa seria usar `tsx` em runtime, mas perderia validacao do build path do DoD.
3. **Reading do `package.json` via `fileURLToPath(import.meta.url) + '../package.json'`** — funciona tanto em `dist/server.js` (apos build) quanto em `src/server.ts` (via tsx) porque `..` resolve no repo root nos dois casos.

## Arquivos criados
- `src/types.ts` — `ToolDef` type + `defineTool` helper
- `src/tools/registry.ts` — re-exports de types.ts (placeholder)
- `src/tools/index.ts` — `tools: ToolDef[] = []` (vazio, populado em F01-E02)
- `src/server.ts` — `createServer()` retorna `{ start, stop }`
- `tests/integration/server.test.ts` — smoke test ponta-a-ponta com SIGINT

## Arquivos modificados
- `src/index.ts` — substituido placeholder por bootstrap real
- `package.json` — `test:coverage` ganhou `--no-file-parallelism`
