# FT06 — describe_table

**Phase:** F01 | **Epic:** E02 | **Status:** pending | **Estimate:** M (6h)

## Objetivo
Retornar descricao completa de uma tabela: colunas, constraints, indices, PK, FKs.

## Input schema
```json
{
  "table": { "type": "string" },
  "schema": { "type": "string", "default": "public" }
}
```

## Output
```json
{
  "schema": "public",
  "name": "users",
  "columns": [
    { "name": "id", "type": "uuid", "nullable": false, "default": "gen_random_uuid()" }
  ],
  "primary_key": ["id"],
  "foreign_keys": [
    { "name": "fk_orders_user", "columns": ["user_id"], "references": { "table": "users", "columns": ["id"] }, "on_delete": "CASCADE" }
  ],
  "constraints": [{ "name": "users_email_unique", "type": "UNIQUE", "columns": ["email"] }],
  "indexes": [{ "name": "idx_users_email", "columns": ["email"], "unique": true }]
}
```

## Criterios de Aceite
- [ ] Colunas via `information_schema.columns` + `pg_attribute` para tipos completos
- [ ] Constraints via `information_schema.table_constraints` + `key_column_usage`
- [ ] Indexes via `pg_indexes` + `pg_index`
- [ ] PK isolada em `primary_key`
- [ ] FKs com `on_delete` e `on_update`
- [ ] Tabela inexistente -> erro `TABLE_NOT_FOUND`
- [ ] Latency <500ms
- [ ] Testes integration: PK simples, PK composta, FK com cascade, unique constraint, multiplos indexes

## Arquivos a criar
- `src/tools/describe-table.ts`
- `src/db/catalog.ts` (queries reutilizaveis de catalogo)
- `tests/integration/tools/describe-table.test.ts`

## Dependencias
- FT03

## Rastreabilidade
- PRD: MUST `describe_table`; US-02
