# Traceability — PRD -> Roadmap

## MUST (v1)

| PRD requisito | Coberto por |
|---|---|
| Conexao via DATABASE_URL + pool | FT03 |
| Transporte stdio | FT02 |
| `list_schemas` | FT04 |
| `list_tables` | FT05 |
| `describe_table` | FT06 |
| `list_indexes` | FT07 |
| `list_constraints` | FT08 |
| `run_select` (SELECT/EXPLAIN gate) | FT09, FT10 |
| `insert_row` (dry-run) | FT11, FT12, FT13 |
| `update_rows` (dry-run) | FT11, FT12, FT14 |
| `delete_rows` (dry-run) | FT11, FT12, FT15 |
| `create_table` (dry-run) | FT16 |
| `alter_table` (dry-run) | FT17 |
| `drop_table` (dry-run) | FT18 |
| `create_index` (dry-run) | FT19 |
| `drop_index` (dry-run) | FT20 |
| Contrato `confirm: boolean` | FT11 |
| Erros `pg` -> `McpError` | FT24 |
| Logs em stderr | FT23 |

## User Stories

| User Story | Coberto por |
|---|---|
| US-01 Listar tabelas | FT04, FT05 |
| US-02 Descrever tabela | FT06, FT07, FT08 |
| US-03 Consultar dados | FT09, FT10 |
| US-04 Criar tabela com confirmacao | FT11, FT12, FT16 |
| US-05 Insert/Update/Delete com preview | FT11, FT12, FT13, FT14, FT15 |
| US-06 Drop com confirmacao | FT11, FT12, FT18 |
| US-07 Erros legiveis | FT24 |

## Non-Functional Requirements

| NFR | Coberto por |
|---|---|
| Performance <500ms para schema | FT04, FT05, FT06 (validados em FT22) |
| Queries parametrizadas | Todos os FTs de DML/DDL (revisado em FT24) |
| `statement_timeout` 10s + pool max 5 | FT03 |
| TS strict + lint zero warnings | FT01 |
| Cobertura >=70% em `db/` e `tools/` | F04 hardening |
| Logs JSON em stderr | FT23 |
| Compat Postgres 13-16 | FT21, FT22 |
