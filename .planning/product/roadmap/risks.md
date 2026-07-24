# Risks — postgres-mcp

> Herda R-01 a R-05 do PRD. Atualizado conforme fases avancam.

## Riscos do PRD

### R-01 — DROP/DELETE executado por engano
**Severidade:** Alta
**Mitigacao:** dry-run obrigatorio (FT11), preview com count + plano (FT12), flag `confirm: true` em todas as tools de DML/DDL
**Owner:** F02 + F03
**Status:** mitigado por design

### R-02 — Pool exaurido / query trancando
**Severidade:** Media
**Mitigacao:** `statement_timeout=10s` e pool max 5 em FT03. Tool `list_locks` deferida a v1.x
**Status:** mitigado parcialmente

### R-03 — Tipos Postgres exoticos quebram serializacao
**Severidade:** Media
**Mitigacao:** FT22 cobre uuid, jsonb, arrays, timestamptz, numeric. Enum/geometry ficam pra v1.x
**Status:** mitigado por testes em F04

### R-04 — SDK MCP / debug ruim
**Severidade:** Media
**Mitigacao:** FT23 (logs JSON estruturados), FT24 (error mapping), integration tests por tool em F04
**Status:** mitigado por hardening

### R-05 — Distribuir publico antes de pronto
**Severidade:** Baixa
**Mitigacao:** v1 nao publica em npm (ver rollout.md); uso local via `node dist/index.js`
**Status:** decisao registrada

## Riscos novos descobertos durante a execucao
_Adicionar conforme aparecem._
