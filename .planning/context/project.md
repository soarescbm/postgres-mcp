# Project — postgres-mcp

## Visao
Servidor MCP (Model Context Protocol) sobre stdio que expoe um banco Postgres ao Claude Code e outros clientes MCP, com tools dedicadas por operacao e dry-run obrigatorio em mutacoes. Ver `PRD.md` para detalhes.

## Stack
TypeScript strict (Node 20+) + `@modelcontextprotocol/sdk` + `pg` (node-postgres) + `vitest` + `eslint`/`prettier`. Transporte stdio. Ambiente alvo: dev/local.

## Onde encontrar
- `CLAUDE.md` — contrato operacional (convencoes, padroes, escopo)
- `PRD.md` (= `.planning/product/prd.md`) — requisitos do produto
- `.planning/product/roadmap/` — decomposicao em phases/epics/features (24 FTs)
- `.planning/context/domain.md` — protocolo MCP + Postgres catalog
- `.planning/context/stack.md` — detalhes da stack escolhida
- `.planning/context/pitfalls.md` — armadilhas conhecidas (15 itens)
- `.planning/state.md` — posicao atual no fluxo

## Phase atual
Discovery completa para **F01 — Scaffold + Schema/Read** (10 features). Proximo: `/pwdev-code:design` de F01-E01 (Project Foundation).

## Decisoes-chave (linha do tempo)
- **2026-05-16:** Framework PWDEV-CODE v1.2.0 inicializado — greenfield, performance profile, audit off
- **2026-05-16:** Stack confirmada — TS + `@modelcontextprotocol/sdk` + `pg`, stdio
- **2026-05-16:** PRD aprovado — v1 cobre CRUD + DDL com tools dedicadas e dry-run obrigatorio; ambiente dev/local apenas
- **2026-05-16:** Roadmap aprovado — 4 phases / 9 epics / 24 features / ~4 semanas
- **2026-05-17:** Discovery F01 — Testcontainers movido para F01 (integration tests reais desde a 1a PR); validador SQL FT09 fixado em `libpg-query` (AST), com fallback regex se binding darwin-arm64 nao estiver disponivel

## Riscos abertos pos-discovery
- Suporte de `libpg-query` em darwin-arm64 (Mac M-series) nao verificado — checar durante `npm install` do FT01 antes de pinar
- Versao exata do `@modelcontextprotocol/sdk` a pinar (validar com `npm view @modelcontextprotocol/sdk version` no FT01)
