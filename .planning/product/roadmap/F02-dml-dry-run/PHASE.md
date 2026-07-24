# F02 — DML com dry-run

**Duracao alvo:** 1 semana
**Foco:** framework de dry-run + tools de mutacao (INSERT/UPDATE/DELETE)

## Objetivos
- Framework `confirm` reutilizavel para qualquer tool de mutacao
- Preview helper que gera EXPLAIN e estima `rowCount`
- 3 tools DML implementadas, ambos modos (dry-run + executado) testados

## Epics
- **E04** Dry-Run Framework (FT11, FT12)
- **E05** DML Tools (FT13, FT14, FT15)

## Entry criteria
- F01 completa (pool funcional, server respondendo)

## Exit criteria
- `insert_row`, `update_rows`, `delete_rows` funcionando em ambos modos
- Cobertura >=70% em `src/tools/`
- Smoke: insert dry-run -> insert confirm -> select retorna a row

## Rastreabilidade PRD
- MUST: tools DML com dry-run; contrato `confirm: boolean`
- US-04, US-05
- R-01 (mitigacao principal)
