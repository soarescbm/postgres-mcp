# FT07 — list_indexes

**Phase:** F01 | **Epic:** E02 | **Status:** pending | **Estimate:** S (2h)

## Objetivo
Listar indices de uma tabela (ou de todo um schema).

## Input schema
```json
{
  "schema": { "type": "string", "default": "public" },
  "table": { "type": "string", "nullable": true }
}
```

## Output
```json
[{ "name": "idx_users_email", "table": "users", "schema": "public", "columns": ["email"], "unique": true, "method": "btree" }]
```

## Criterios de Aceite
- [ ] Consulta `pg_indexes` + `pg_index`
- [ ] `table` opcional (sem ele -> lista do schema inteiro)
- [ ] Inclui `method` (`btree`, `hash`, `gin`, etc.)
- [ ] Teste integration cobre btree + unique + gin

## Arquivos a criar
- `src/tools/list-indexes.ts`
- `tests/integration/tools/list-indexes.test.ts`

## Dependencias
- FT03

## Rastreabilidade
- PRD: MUST `list_indexes`; US-02
