# F01 — Scaffold + Schema/Read

**Duracao alvo:** 1 semana
**Foco:** colocar o servidor MCP em pe + tools de leitura/schema

## Objetivos
- Bootstrap completo do projeto TypeScript
- Servidor MCP rodando em stdio
- Pool Postgres com lifecycle correto
- 6 tools de leitura/schema implementadas e testadas
- **Testcontainers Postgres configurado** (helper compartilhado, Postgres 16 default) — movido de F04 no discovery 2026-05-17

## Epics
- **E01** Project Foundation (FT01-FT03)
- **E02** Schema Tools (FT04-FT08)
- **E03** Read Query (FT09-FT10)

## Entry criteria
- PRD aprovado
- Stack confirmada (TS + @modelcontextprotocol/sdk + pg)
- Postgres local disponivel para testes

## Exit criteria
- Cliente MCP consegue conectar e chamar:
  - `list_schemas`, `list_tables`, `describe_table`, `list_indexes`, `list_constraints`, `run_select`
- Cobertura inicial >=50% em `src/db/` e `src/tools/`
- `tsc --noEmit` e `eslint` limpos
- Integration tests rodando contra Postgres real via Testcontainers (helper em `tests/helpers/postgres.ts`)

## Entregaveis
- `src/` populado com server, pool, 6 tools
- `tests/unit/` e `tests/integration/` com base montada
- README minimo de "como rodar local"

## Rastreabilidade PRD
- MUST: conexao via DATABASE_URL, stdio, tools de schema/read
- US-01, US-02, US-03
