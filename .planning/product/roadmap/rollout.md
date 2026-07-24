# Rollout — postgres-mcp v1

## Distribuicao
**v1:** uso pessoal/local. Sem publicacao no npm registry. Cliente configura `mcp.json` apontando para `node /caminho/postgres-mcp/dist/index.js`.

## Pre-requisitos do usuario
- Node 20+
- Postgres 13+ acessivel via `DATABASE_URL`
- Cliente MCP (Claude Code, Claude Desktop, etc.)

## Configuracao de exemplo (`mcp.json`)
```json
{
  "mcpServers": {
    "postgres-mcp": {
      "command": "node",
      "args": ["/abs/path/postgres-mcp/dist/index.js"],
      "env": {
        "DATABASE_URL": "postgresql://user:pass@localhost:5432/db"
      }
    }
  }
}
```

## Gating para v1 (corte de release)
1. Smoke test do PRD passa ponta-a-ponta (ver validation.md)
2. Matriz Postgres 13/14/15/16 verde (FT21, FT22)
3. Cobertura >=70% em `src/db/` e `src/tools/`
4. README com exemplo de `mcp.json`

## Pos-v1 (nao bloqueia release)
- Publicar em npm como `postgres-mcp`
- Transporte HTTP/SSE
- Multi-DB
- Tool `list_locks`, resources MCP, EXPLAIN ANALYZE
