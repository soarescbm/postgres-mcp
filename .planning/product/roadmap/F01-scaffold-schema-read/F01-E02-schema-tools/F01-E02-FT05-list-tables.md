# FT05 — list_tables

**Phase:** F01 | **Epic:** E02 | **Status:** pending | **Estimate:** S (3h)

## Objetivo
Listar tabelas (e opcionalmente views) de um schema.

## Input schema
```json
{
  "schema": { "type": "string", "default": "public" },
  "include_views": { "type": "boolean", "default": false }
}
```

## Output
```json
[{ "name": "users", "schema": "public", "type": "table", "rowEstimate": 1234 }]
```

## Criterios de Aceite
- [ ] Consulta `information_schema.tables` filtrando `table_schema = $1`
- [ ] `type` reflete `BASE TABLE` -> `table`, `VIEW` -> `view`
- [ ] `rowEstimate` via `pg_class.reltuples` (rapido, aproximado)
- [ ] Schema invalido -> retorna array vazio (nao erro)
- [ ] Latency <500ms para bancos com 200 tabelas
- [ ] Testes integration: tabela normal, view, schema vazio, schema inexistente

## Arquivos a criar
- `src/tools/list-tables.ts`
- `tests/integration/tools/list-tables.test.ts`

## Dependencias
- FT03

## Rastreabilidade
- PRD: MUST `list_tables`; US-01; NFR performance <500ms
