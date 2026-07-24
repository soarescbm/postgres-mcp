# Requirements — postgres-mcp v1

## Requisitos Funcionais (MoSCoW)
> Fonte autoritativa: `PRD.md` secao 3. Aqui o resumo executavel.

### MUST (v1)
- Conexao via `DATABASE_URL`, pool unico, lifecycle SIGINT/SIGTERM
- Transporte stdio
- 6 tools de leitura (sem dry-run): `list_schemas`, `list_tables`, `describe_table`, `list_indexes`, `list_constraints`, `run_select` (gate SELECT/EXPLAIN via AST)
- 3 tools DML com dry-run: `insert_row`, `update_rows`, `delete_rows`
- 5 tools DDL com dry-run: `create_table`, `alter_table`, `drop_table`, `create_index`, `drop_index`
- Contrato `confirm: boolean` em todas as mutacoes
- Erros `pg` -> `McpError` com codes (`INVALID_QUERY`, `CONSTRAINT_VIOLATION`, `TABLE_NOT_FOUND`, `QUERY_TIMEOUT`, etc.)
- Logs JSON em stderr (stdout reservado para protocolo)

### SHOULD (v1.x)
- Resources MCP expondo schema do banco
- `EXPLAIN ANALYZE` opcional em `run_select`
- Cobertura para tipos comuns: uuid, jsonb, arrays, timestamptz, numeric

### WON'T (v1)
- Transporte HTTP/SSE
- Multi-database
- Migrations / versionamento
- Producao/staging
- Publicacao polida no npm
- Confirmacao via transacao explicita

## Requisitos Nao-Funcionais
| Categoria | Alvo |
|---|---|
| Performance schema tools | <500ms para 200 tabelas |
| `statement_timeout` | 10s default |
| Pool max | 5 conexoes |
| TS strict | sem `any` implicito, `noUncheckedIndexedAccess` |
| Lint | zero warnings |
| Cobertura | F01 >=50% / F04 >=70% em `src/db/` e `src/tools/` |
| Compatibilidade Postgres | 13, 14, 15, 16 (matriz CI) |

## Acceptance Criteria (smoke test v1)
Ver `.planning/product/roadmap/validation.md` — roteiro DoD completo.

## Quality Gates por Phase
- **F01:** TS compila, eslint limpo, vitest verde, cobertura >=50%, `list_tables` chamada via cliente MCP funciona, **Testcontainers Postgres rodando integration tests desde aqui**
- **F02:** + dry-run framework testado, 3 tools DML em ambos modos
- **F03:** + 5 tools DDL em ambos modos
- **F04:** + matriz Postgres 13-16 verde, cobertura >=70%, `DATABASE_URL` nao vaza em log (grep test), README + exemplo `mcp.json`

## Decisoes tecnicas registradas no discovery (2026-05-17)
- **Testcontainers em F01** — integration tests reais desde a primeira PR. FT21 (originalmente em F04) e movido para F01. F04-E07 passa a focar em **matriz de versoes Postgres + cobertura de tipos exoticos**, nao mais em "setup".
- **SQL validator (FT09) = `libpg-query` (AST)** — escolha por robustez vs ataques (comentarios, multiplos statements). Risco aberto: binding nativo darwin-arm64. **Fallback obrigatorio:** se durante o `npm install` do FT01 o binding falhar em ARM64, voltar para regex defensivo e atualizar este arquivo + FT09.
