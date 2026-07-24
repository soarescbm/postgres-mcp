# FT22 — Type coverage

**Phase:** F04 | **Epic:** E07 | **Status:** pending | **Estimate:** M (5h)

## Objetivo
Garantir que tipos Postgres comuns serializam corretamente atraves do servidor MCP.

## Tipos cobertos (MUST)
- `uuid`
- `text`, `varchar`
- `integer`, `bigint`
- `numeric(p, s)`
- `boolean`
- `date`, `timestamp`, `timestamptz`
- `json`, `jsonb`
- arrays (`text[]`, `int[]`)

## Tipos cobertos (SHOULD se sobrar tempo)
- `enum`
- `interval`
- `bytea`

## Criterios de Aceite
- [ ] Test integration que cria tabela com todos os tipos, faz INSERT + SELECT, verifica round-trip
- [ ] Validacao tanto via `run_select` quanto via `describe_table`
- [ ] Documentacao de tipos suportados + nao suportados no README

## Arquivos a criar
- `tests/integration/types/round-trip.test.ts`
- secao no README sobre tipos suportados

## Dependencias
- FT21

## Rastreabilidade
- PRD: SHOULD cobertura de tipos; R-03
