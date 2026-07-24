# F04 — Hardening + Release Interno

**Duracao alvo:** 1 semana
**Foco:** confiabilidade, observabilidade, testes contra matriz Postgres, README

## Objetivos
- Testes integration contra Postgres 13/14/15/16 via Testcontainers
- Cobertura ampla de tipos exoticos
- Logger JSON estruturado em stderr com correlation por request
- Mapping completo de erros `pg` -> `McpError` codes
- README "como rodar local" + exemplo de `mcp.json`

## Epics
- **E07** Test Matrix (FT21, FT22)
- **E08** Reliability + Observability (FT23, FT24)

## Entry criteria
- F01, F02, F03 completas

## Exit criteria
- Smoke test ponta-a-ponta passa em Postgres 13, 14, 15, 16
- Cobertura final >=70% em `src/db/` e `src/tools/`
- README presente com setup + smoke test scripted
- Zero leaks de `DATABASE_URL` em logs (verificado em test)

## Rastreabilidade PRD
- NFR: cobertura, performance, observabilidade
- R-03, R-04
