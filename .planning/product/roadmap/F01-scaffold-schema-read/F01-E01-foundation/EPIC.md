# E01 — Project Foundation

**Phase:** F01
**Foco:** infra base do projeto e do servidor MCP

## Features
- **FT01** Bootstrap TypeScript + scripts
- **FT02** MCP server entry (stdio transport)
- **FT03** Pool de conexoes Postgres + lifecycle

## Dependencias
- Nenhuma (E01 inicia o projeto)

## Saidas
- `package.json` com scripts (build, dev, test, lint, typecheck)
- `tsconfig.json` strict
- `src/index.ts` + `src/server.ts`
- `src/db/pool.ts` com lifecycle SIGINT/SIGTERM
