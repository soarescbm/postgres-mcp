# E04 — Dry-Run Framework

**Phase:** F02
**Foco:** abstracao reutilizavel para `confirm: boolean` + preview de impacto

## Features
- **FT11** Contrato `confirm: boolean`
- **FT12** Preview helpers

## Dependencias
- F01 completa

## Saidas
- `src/db/dry-run.ts` com `withDryRun(opts, executor)`
- Helpers `previewPlan(sql, params)` e `estimateAffected(table, where, params)`
