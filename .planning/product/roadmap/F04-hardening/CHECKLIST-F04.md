# Checklist — F04

## E07 — Test Matrix
- [ ] FT21 — Matriz Postgres 13/14/15 (Testcontainers SETUP ja feito em F01; aqui ampliar para versoes anteriores no CI)
- [ ] FT22 — Type coverage (uuid, jsonb, arrays, timestamptz, numeric, enum)

## E08 — Reliability + Observability
- [ ] FT23 — Logger JSON em stderr
- [ ] FT24 — Error mapping pg -> McpError

## Gates finais (release interno v1)
- [ ] Smoke test do PRD ponta-a-ponta passa
- [ ] CI roda matriz Postgres 13/14/15/16 verde
- [ ] Cobertura >=70% em `src/db/` e `src/tools/`
- [ ] README com setup + exemplo `mcp.json`
- [ ] Pool encerra graciosamente em SIGINT/SIGTERM (test)
- [ ] `DATABASE_URL` nao aparece em test output (grep)
