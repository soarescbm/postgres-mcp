# FT02 — MCP server entry (stdio)

**Phase:** F01 | **Epic:** E01 | **Status:** pending | **Estimate:** S (4h)

## Objetivo
Subir o servidor MCP com transporte stdio, registrar listagem de tools e despachar chamadas.

## Criterios de Aceite
- [ ] `src/index.ts` faz bootstrap e chama `server.start()`
- [ ] `src/server.ts` cria `Server` com `name=postgres-mcp` + `version`, registra `ListToolsRequestSchema` e `CallToolRequestSchema`
- [ ] Transporte `StdioServerTransport` conectado
- [ ] Stdout reservado ao protocolo MCP; stderr para logs
- [ ] SIGINT/SIGTERM fecham servidor e pool corretamente
- [ ] `npm run build && node dist/index.js` responde a `tools/list` (validavel via stdin manual ou client MCP)

## Arquivos a criar
- `src/index.ts`
- `src/server.ts`
- `src/tools/registry.ts` (registry vazio, populado conforme tools chegam)
- `src/types.ts`

## Dependencias
- FT01 (toolchain)

## Notas tecnicas
- Registry como array de `{ name, description, inputSchema, handler }` para facilitar adicao
- `process.on('SIGTERM', ...)` e `process.on('SIGINT', ...)` chamam shutdown

## Rastreabilidade
- PRD: MUST transporte stdio
