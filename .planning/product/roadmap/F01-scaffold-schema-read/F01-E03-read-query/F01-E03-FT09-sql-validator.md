# FT09 — SQL validator (SELECT/EXPLAIN gate)

**Phase:** F01 | **Epic:** E03 | **Status:** pending | **Estimate:** M (5h)

## Objetivo
Validar que uma string SQL contem **apenas** statements de leitura (`SELECT`, `EXPLAIN`, `WITH ... SELECT`). Rejeitar qualquer outra coisa.

## Criterios de Aceite
- [ ] Funcao `isReadOnlyQuery(sql: string): { ok: true } | { ok: false, reason: string }`
- [ ] Aceita: `SELECT ...`, `EXPLAIN ...`, `EXPLAIN ANALYZE SELECT ...`, `WITH ... SELECT ...`
- [ ] Rejeita: `INSERT`, `UPDATE`, `DELETE`, `DROP`, `CREATE`, `ALTER`, `GRANT`, `TRUNCATE`, `COPY`, `VACUUM`, `BEGIN`, `COMMIT`
- [ ] Rejeita multiplos statements (`SELECT 1; DELETE FROM users`)
- [ ] Considera comentarios (`--`, `/* */`) sem ser enganado por palavras-chave neles
- [ ] **Tech decision FIXADA em discovery 2026-05-17:** AST via `libpg-query`. **Fallback obrigatorio:** se binding nativo darwin-arm64 (Mac M-series) falhar durante `npm install` do FT01, voltar para regex defensivo e atualizar `.planning/context/requirements.md` + este arquivo. Verificar em ambiente alvo ANTES de pinar versao.
- [ ] Testes unit cobrem ~30 casos (golden + adversarios: queries com strings que contem "DROP", comentarios contendo "DELETE", multiplos statements via `;` em strings, etc.)

## Arquivos a criar
- `src/db/sql-validator.ts`
- `tests/unit/db/sql-validator.test.ts`

## Dependencias
- FT01

## Rastreabilidade
- PRD: MUST `run_select` (gate); R-01 (mitigacao parcial)
