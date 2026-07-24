# FT14 — update_rows

**Phase:** F02 | **Epic:** E05 | **Status:** pending | **Estimate:** M (4h)

## Objetivo
Atualizar rows que casam com `where`, com dry-run obrigatorio.

## Input schema
```json
{
  "table": { "type": "string" },
  "schema": { "type": "string", "default": "public" },
  "set": { "type": "object" },
  "where": { "type": "object" },
  "confirm": { "type": "boolean", "default": false }
}
```

`where` e um dict de igualdade simples (`{ id: 1 }` vira `id = $1`). SQL livre em where fica para v1.x.

## Criterios de Aceite
- [ ] Sem `where` ou where vazio -> rejeita com `MISSING_WHERE` (protecao contra updates massivos)
- [ ] Sem `confirm` -> preview com `estimatedRows` (via `estimateAffected`) + plano
- [ ] Com `confirm` -> executa, retorna `affectedRows`
- [ ] Erro de constraint -> `CONSTRAINT_VIOLATION`
- [ ] Testes integration: update 1 row, update N rows, where vazio rejeitado, FK violation

## Arquivos a criar
- `src/tools/update-rows.ts`
- `tests/integration/tools/update-rows.test.ts`

## Dependencias
- FT11, FT12

## Rastreabilidade
- PRD: MUST `update_rows`; US-05; R-01
