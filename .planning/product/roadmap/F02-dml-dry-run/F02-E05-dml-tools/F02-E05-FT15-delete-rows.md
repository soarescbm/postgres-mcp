# FT15 — delete_rows

**Phase:** F02 | **Epic:** E05 | **Status:** pending | **Estimate:** M (3h)

## Objetivo
Deletar rows com dry-run obrigatorio.

## Input schema
```json
{
  "table": { "type": "string" },
  "schema": { "type": "string", "default": "public" },
  "where": { "type": "object" },
  "confirm": { "type": "boolean", "default": false }
}
```

## Criterios de Aceite
- [ ] Sem `where` ou where vazio -> rejeita com `MISSING_WHERE`
- [ ] Sem `confirm` -> preview com `estimatedRows`
- [ ] Com `confirm` -> executa, retorna `affectedRows`
- [ ] Erro de FK -> `CONSTRAINT_VIOLATION` com hint sobre cascade
- [ ] Testes integration: delete 1, delete N, where vazio rejeitado, FK violation, cascade visivel no preview

## Arquivos a criar
- `src/tools/delete-rows.ts`
- `tests/integration/tools/delete-rows.test.ts`

## Dependencias
- FT11, FT12

## Rastreabilidade
- PRD: MUST `delete_rows`; US-05; R-01
