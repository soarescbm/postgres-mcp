# FT19 — create_index

**Phase:** F03 | **Epic:** E06 | **Status:** pending | **Estimate:** S (2h)

## Objetivo
Criar um indice (btree default; outros metodos no SHOULD).

## Input schema
```json
{
  "table": { "type": "string" },
  "schema": { "type": "string", "default": "public" },
  "columns": { "type": "array", "items": { "type": "string" } },
  "unique": { "type": "boolean", "default": false },
  "name": { "type": "string", "nullable": true },
  "method": { "type": "string", "default": "btree" },
  "confirm": { "type": "boolean", "default": false }
}
```

## Criterios de Aceite
- [ ] Gera nome auto (`idx_<table>_<col1>_<col2>`) se `name` nao informado
- [ ] Suporte a btree (v1); gin/gist em v1.x
- [ ] Sem `confirm` -> preview com DDL
- [ ] Com `confirm` -> executa
- [ ] Testes integration: index simples, unique, composto

## Arquivos a criar
- `src/tools/create-index.ts`
- `tests/integration/tools/create-index.test.ts`

## Dependencias
- FT11

## Rastreabilidade
- PRD: MUST `create_index`
