# FT21 — Matriz Postgres (Testcontainers ampliada)

**Phase:** F04 | **Epic:** E07 | **Status:** pending | **Estimate:** S (2h — escopo reduzido)

> **Mudanca registrada em discovery 2026-05-17:** o setup base de Testcontainers (helper `tests/helpers/postgres.ts`, integration tests para schema/read tools) foi **movido para F01**. Este FT agora cobre apenas a ampliacao para versoes anteriores (13/14/15) no CI.

## Objetivo
Ampliar a matriz Postgres no CI para incluir versoes 13, 14 e 15 (16 ja em uso desde F01).

## Criterios de Aceite
- [ ] Helper `startPg` (criado em F01) ja aceita versao 13/14/15/16 — confirmar
- [ ] CI rodando matrix de 4 versoes em GitHub Actions (`.github/workflows/ci.yml`)
- [ ] Pipeline verde em todas as versoes (ou documentar incompatibilidade conhecida e ajustar)
- [ ] Tempo total de matrix run <10min
- [ ] Versoes documentadas no README + secao "Compatibilidade"

## Arquivos a criar
- `tests/helpers/postgres.ts`
- `.github/workflows/ci.yml`

## Dependencias
- F03 completa

## Rastreabilidade
- PRD: NFR compat Postgres 13-16
