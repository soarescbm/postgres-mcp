# FT24 — Error mapping pg -> McpError

**Phase:** F04 | **Epic:** E08 | **Status:** pending | **Estimate:** M (4h)

## Objetivo
Mapear erros `pg` (SQLSTATE codes) para codigos `McpError` humano-legiveis. Centralizar em util reutilizavel.

## Mapeamento alvo
| pg.code (SQLSTATE) | mcp code | Mensagem |
|---|---|---|
| 23505 (unique_violation) | `CONSTRAINT_VIOLATION` | "Valor duplicado em ..." |
| 23503 (foreign_key_violation) | `CONSTRAINT_VIOLATION` | "Violacao de FK ..." |
| 23502 (not_null_violation) | `CONSTRAINT_VIOLATION` | "Coluna ... nao permite NULL" |
| 23514 (check_violation) | `CONSTRAINT_VIOLATION` | "Violacao de CHECK ..." |
| 42P01 (undefined_table) | `TABLE_NOT_FOUND` | "Tabela ... nao encontrada" |
| 42703 (undefined_column) | `COLUMN_NOT_FOUND` | "Coluna ... nao encontrada" |
| 42601 (syntax_error) | `INVALID_QUERY` | "Erro de sintaxe: ..." |
| 57014 (query_canceled / statement_timeout) | `QUERY_TIMEOUT` | "Query excedeu timeout de Xms" |
| 53300 (too_many_connections) | `POOL_EXHAUSTED` | "Pool de conexoes saturado" |
| outros | `DATABASE_ERROR` | mensagem generica + code original em `data.pgCode` |

## Criterios de Aceite
- [ ] `src/db/errors.ts` exporta `mapPgError(err): McpError`
- [ ] Nunca expoe stack trace interno; preserva `pg.code` em `data.pgCode`
- [ ] Aplicado em todas as tools de DML/DDL e em `run_select`
- [ ] Testes unit para cada codigo do mapping
- [ ] Testes integration: trigger cada erro real (unique violation, FK, syntax)

## Arquivos a criar
- `src/db/errors.ts`
- `tests/unit/db/errors.test.ts`
- `tests/integration/db/errors.test.ts`

## Dependencias
- FT11 (consome o framework de dry-run)

## Rastreabilidade
- PRD: MUST erros legiveis; US-07; R-04
