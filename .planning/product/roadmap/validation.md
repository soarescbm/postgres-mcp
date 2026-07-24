# Validation — postgres-mcp v1

## Smoke test ponta-a-ponta (DoD do PRD)

Roteiro contra Postgres local com schema `public` vazio:

- [ ] Cliente MCP conecta sem erro
- [ ] `list_schemas` retorna ao menos `public`, `information_schema`, `pg_catalog`
- [ ] `list_tables(schema='public')` retorna lista (pode ser vazia)
- [ ] `create_table` em dry-run retorna SQL
- [ ] `create_table` com `confirm: true` cria a tabela `todos`
- [ ] `describe_table('todos')` retorna colunas, PK, defaults
- [ ] `insert_row` em dry-run retorna preview
- [ ] `insert_row` com `confirm: true` insere 3 rows
- [ ] `run_select('SELECT * FROM todos')` retorna 3 rows
- [ ] `update_rows` em dry-run retorna count estimado
- [ ] `update_rows` com `confirm: true` atualiza N rows
- [ ] `delete_rows` em dry-run retorna count
- [ ] `delete_rows` com `confirm: true` deleta
- [ ] `drop_table('todos')` em dry-run lista dependencias
- [ ] `drop_table('todos')` com `confirm: true` remove

## Checklist de qualidade

- [ ] `tsc --noEmit` zero erros
- [ ] `eslint` zero warnings
- [ ] `vitest run --coverage` verde, >=70% em `src/db/` e `src/tools/`
- [ ] Matriz Postgres 13/14/15/16 verde no CI (ou local)
- [ ] `DATABASE_URL` nunca aparece em logs (grep no test output)
- [ ] Pool encerra em SIGINT (test integration)
- [ ] Erros `pg` mapeados para `McpError` com `code` legivel
