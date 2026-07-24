# E02 — Schema Tools (read-only)

**Phase:** F01
**Foco:** tools de leitura do catalogo Postgres (`information_schema` + `pg_catalog`)

## Features
- **FT04** list_schemas
- **FT05** list_tables
- **FT06** describe_table
- **FT07** list_indexes
- **FT08** list_constraints

## Dependencias
- E01 completo (pool + server)

## Saidas
- 5 tools registradas; documentadas via `inputSchema` JSON Schema; testes unit + integration
