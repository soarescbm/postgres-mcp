# Checklist — F01

## E01 — Project Foundation
- [ ] FT01 — Bootstrap TypeScript + scripts
- [ ] FT02 — MCP server entry (stdio)
- [ ] FT03 — Pool de conexoes Postgres

## E02 — Schema Tools
- [ ] FT04 — list_schemas
- [ ] FT05 — list_tables
- [ ] FT06 — describe_table
- [ ] FT07 — list_indexes
- [ ] FT08 — list_constraints

## E03 — Read Query
- [ ] FT09 — SQL validator (SELECT/EXPLAIN gate)
- [ ] FT10 — run_select

## Gates
- [ ] `tsc --noEmit` zero erros
- [ ] `eslint` zero warnings
- [ ] `vitest run` verde
- [ ] Cobertura >=50%
- [ ] Integration tests usando Testcontainers (Postgres 16) — movido de F04 no discovery 2026-05-17
- [ ] Smoke local: cliente MCP consegue chamar `list_tables`
