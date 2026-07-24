# FT04 — list_schemas

**Phase:** F01 | **Epic:** E02 | **Status:** pending | **Estimate:** S (2h)

## Objetivo
Listar os schemas do banco filtrando os internos (`pg_*`, `information_schema`).

## Input schema
```json
{
  "include_system": { "type": "boolean", "default": false }
}
```

## Output
```json
[{ "name": "public", "owner": "postgres" }]
```

## Criterios de Aceite
- [ ] Consulta `information_schema.schemata`
- [ ] Filtra schemas `pg_*` e `information_schema` quando `include_system=false`
- [ ] Retorna ordenado por nome
- [ ] Latency <500ms para bancos com ate 100 schemas
- [ ] Teste integration cobre default e `include_system=true`

## Arquivos a criar
- `src/tools/list-schemas.ts`
- `tests/integration/tools/list-schemas.test.ts`

## Dependencias
- FT03

## Rastreabilidade
- PRD: MUST `list_schemas`; US-01
