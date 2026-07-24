# Checklist — F02

## E04 — Dry-Run Framework
- [ ] FT11 — Contrato `confirm: boolean`
- [ ] FT12 — Preview helpers (EXPLAIN, count estimate)

## E05 — DML Tools
- [ ] FT13 — insert_row
- [ ] FT14 — update_rows
- [ ] FT15 — delete_rows

## Gates
- [ ] Cobertura >=70% em `src/tools/`
- [ ] Teste: cada tool retorna preview sem executar quando `confirm=false`
- [ ] Teste: cada tool executa quando `confirm=true`
- [ ] Teste: tool com input invalido (table inexistente, constraint violation) retorna `McpError`
