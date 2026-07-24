# FT10 — run_select

**Phase:** F01 | **Epic:** E03 | **Status:** pending | **Estimate:** S (3h)

## Objetivo
Tool MCP que executa SELECT/EXPLAIN passando pelo validador e retorna resultado estruturado.

## Input schema
```json
{
  "sql": { "type": "string" },
  "params": { "type": "array", "items": { "type": "any" }, "default": [] },
  "explain": { "type": "boolean", "default": false }
}
```

## Output
```json
{
  "columns": [{ "name": "id", "type": "uuid" }],
  "rows": [{ "id": "..." }],
  "rowCount": 1,
  "durationMs": 12
}
```

## Criterios de Aceite
- [ ] Chama `isReadOnlyQuery` antes de executar; se rejeita -> `McpError` com `code: INVALID_QUERY`
- [ ] Aceita `params` posicionais (`$1`, `$2`)
- [ ] Quando `explain: true` -> wrappa em `EXPLAIN (FORMAT JSON) ...` automaticamente
- [ ] Retorna `columns` com nome + tipo (do `fields` do `pg`)
- [ ] Mede `durationMs`
- [ ] Decisao no design: limite implicito de tamanho de resposta? Default sem limite na v1
- [ ] Testes integration: SELECT simples, EXPLAIN, query com params, query rejeitada (DELETE), query com erro de sintaxe

## Arquivos a criar
- `src/tools/run-select.ts`
- `tests/integration/tools/run-select.test.ts`

## Dependencias
- FT03, FT09

## Rastreabilidade
- PRD: MUST `run_select`; US-03; R-01 (mitigacao)
