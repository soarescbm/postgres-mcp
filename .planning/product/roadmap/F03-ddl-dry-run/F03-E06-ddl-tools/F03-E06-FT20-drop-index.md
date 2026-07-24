# FT20 — drop_index

**Phase:** F03 | **Epic:** E06 | **Status:** pending | **Estimate:** S (1h)

## Objetivo
Remover um indice por nome.

## Input schema
```json
{
  "name": { "type": "string" },
  "schema": { "type": "string", "default": "public" },
  "if_exists": { "type": "boolean", "default": false },
  "confirm": { "type": "boolean", "default": false }
}
```

## Criterios de Aceite
- [ ] Verifica que indice existe no preview
- [ ] Warning se indice e PK ou unica constraint (rejeitar drop direto)
- [ ] Sem `confirm` -> preview
- [ ] Com `confirm` -> executa
- [ ] Testes integration: drop normal, if_exists, tentativa de dropar PK

## Arquivos a criar
- `src/tools/drop-index.ts`
- `tests/integration/tools/drop-index.test.ts`

## Dependencias
- FT11

## Rastreabilidade
- PRD: MUST `drop_index`
