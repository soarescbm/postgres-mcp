# FT16 — create_table

**Phase:** F03 | **Epic:** E06 | **Status:** pending | **Estimate:** M (5h)

## Objetivo
Criar uma tabela com colunas, tipos, defaults, constraints inline. Dry-run mostra DDL gerado.

## Input schema
```json
{
  "name": { "type": "string" },
  "schema": { "type": "string", "default": "public" },
  "columns": {
    "type": "array",
    "items": {
      "name": "string",
      "type": "string",
      "nullable": "boolean?",
      "default": "string?",
      "primary_key": "boolean?",
      "unique": "boolean?",
      "references": "{ table, column, on_delete? }?"
    }
  },
  "if_not_exists": { "type": "boolean", "default": false },
  "confirm": { "type": "boolean", "default": false }
}
```

## Criterios de Aceite
- [ ] Constroi DDL a partir do shape de `columns`
- [ ] Suporte a: text, varchar(n), integer, bigint, numeric(p,s), boolean, date, timestamp, timestamptz, uuid, jsonb
- [ ] PK inline (uma coluna) ou via constraint composta
- [ ] FK via `references: { table, column, on_delete? }`
- [ ] Sem `confirm` -> preview com DDL renderizado
- [ ] Com `confirm` -> executa
- [ ] Erro de sintaxe / tabela ja existe -> `McpError` com codigo apropriado
- [ ] Testes integration: tabela simples, PK composta, FK com cascade, IF NOT EXISTS, tipos comuns

## Arquivos a criar
- `src/tools/create-table.ts`
- `src/db/ddl-builder.ts` (utilitario compartilhado)
- `tests/integration/tools/create-table.test.ts`

## Dependencias
- FT11, FT12

## Rastreabilidade
- PRD: MUST `create_table`; US-04
