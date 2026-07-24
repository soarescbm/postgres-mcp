# FT13 — insert_row

**Phase:** F02 | **Epic:** E05 | **Status:** pending | **Estimate:** M (4h)

## Objetivo
Inserir uma row em uma tabela com dry-run obrigatorio.

## Input schema
```json
{
  "table": { "type": "string" },
  "schema": { "type": "string", "default": "public" },
  "values": { "type": "object" },
  "returning": { "type": "array", "items": { "type": "string" }, "default": ["*"] },
  "confirm": { "type": "boolean", "default": false }
}
```

## Output (preview)
```json
{ "mode": "preview", "sql": "INSERT INTO public.users (...) VALUES ($1, $2)", "estimatedRows": 1, "warnings": [] }
```

## Output (executed)
```json
{ "mode": "executed", "affectedRows": 1, "result": [{ "id": "..." }], "durationMs": 8 }
```

## Criterios de Aceite
- [ ] Constroi SQL parametrizado a partir das keys/values
- [ ] Valida que `table` existe (consulta catalog antes; senao erro `TABLE_NOT_FOUND`)
- [ ] Sem `confirm` -> preview com SQL renderizado + warnings se constraint NOT NULL pode falhar
- [ ] Com `confirm` -> executa em transacao, retorna `result` com `RETURNING`
- [ ] Erro de constraint -> `McpError code: CONSTRAINT_VIOLATION`
- [ ] Testes integration: insert simples, RETURNING customizado, FK violation, NOT NULL violation, tabela inexistente

## Arquivos a criar
- `src/tools/insert-row.ts`
- `tests/integration/tools/insert-row.test.ts`

## Dependencias
- FT11, FT12, FT06 (para validar table via catalog)

## Rastreabilidade
- PRD: MUST `insert_row`; US-05
