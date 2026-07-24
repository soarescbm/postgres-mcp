# FT17 — alter_table

**Phase:** F03 | **Epic:** E06 | **Status:** pending | **Estimate:** M (5h)

## Objetivo
Alterar uma tabela: adicionar/remover/renomear coluna, mudar default, mudar nullable.

## Input schema (acao discriminada)
```json
{
  "table": { "type": "string" },
  "schema": { "type": "string", "default": "public" },
  "action": {
    "oneOf": [
      { "type": "add_column", "column": "name", "data_type": "text", "nullable?": "boolean", "default?": "string" },
      { "type": "drop_column", "column": "name", "cascade?": "boolean" },
      { "type": "rename_column", "from": "old", "to": "new" },
      { "type": "set_default", "column": "name", "default?": "string" },
      { "type": "set_nullable", "column": "name", "nullable": "boolean" }
    ]
  },
  "confirm": { "type": "boolean", "default": false }
}
```

## Criterios de Aceite
- [ ] 5 acoes suportadas, cada uma gerando `ALTER TABLE` correto
- [ ] `drop_column` com `cascade=true` mostra FKs afetadas no preview
- [ ] Sem `confirm` -> preview
- [ ] Com `confirm` -> executa
- [ ] Testes integration: cada acao + drop_column cascade

## Arquivos a criar
- `src/tools/alter-table.ts`
- `tests/integration/tools/alter-table.test.ts`

## Dependencias
- FT11, FT12, FT16 (ddl-builder)

## Rastreabilidade
- PRD: MUST `alter_table`
