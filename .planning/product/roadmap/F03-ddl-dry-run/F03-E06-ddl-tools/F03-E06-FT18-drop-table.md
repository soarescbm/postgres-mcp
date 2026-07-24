# FT18 — drop_table

**Phase:** F03 | **Epic:** E06 | **Status:** pending | **Estimate:** S (3h)

## Objetivo
Dropar uma tabela. Preview lista FKs e views/materialized views que dependem dela.

## Input schema
```json
{
  "table": { "type": "string" },
  "schema": { "type": "string", "default": "public" },
  "cascade": { "type": "boolean", "default": false },
  "if_exists": { "type": "boolean", "default": false },
  "confirm": { "type": "boolean", "default": false }
}
```

## Criterios de Aceite
- [ ] Sem `confirm` -> preview com `dependencies: [{ table, fk_name }]`
- [ ] Preview alerta se ha dependencias mas `cascade=false` (warning: "drop falhara")
- [ ] Com `confirm` -> executa
- [ ] `if_exists` evita erro se tabela nao existe
- [ ] Testes integration: drop simples, drop com FK + cascade, drop com FK sem cascade (erro), drop com view dependente

## Arquivos a criar
- `src/tools/drop-table.ts`
- `tests/integration/tools/drop-table.test.ts`

## Dependencias
- FT11, FT12

## Rastreabilidade
- PRD: MUST `drop_table`; US-06; R-01
