# QA Report — F03-E06 DDL Tools

**Data:** 2026-05-24
**Auditor:** agent-qa
**Escopo:** 5 DDL tools + `ddl-sql.ts` + extensions `catalog.ts`/`errors.ts` — conclusao PRD MUST v1 (14 tools)

---

## Veredicto

**ADEQUATE** — todos os testes passam, invariantes criticas comprovadas, cobertura acima dos gates do spec.
Dois branches uncovered classificados como nice-to-have (combinacao rara: `if_exists=true` + tabela/indice inexistente + `confirm=false`).

---

## Resultados de execucao

### Unit tests (F03-E06)

| Arquivo | Testes | Status | Duracao |
|---------|--------|--------|---------|
| `tests/unit/ddl-sql.test.ts` | 58 passed / 0 failed | verde | 121ms |
| `tests/unit/catalog.test.ts` (bloco novo) | 11 novos (25 total) / 0 failed | verde | 138ms |
| **Subtotal unit F03-E06** | **69 novos** | verde | ~259ms |

### Integration tests (F03-E06)

| Arquivo | Testes | Status | Duracao |
|---------|--------|--------|---------|
| `tests/integration/tools/create-table.test.ts` | 8 / 0 failed | verde | ~45ms |
| `tests/integration/tools/alter-table.test.ts` | 12 / 0 failed | verde | ~100ms |
| `tests/integration/tools/drop-table.test.ts` | 8 / 0 failed | verde | ~100ms |
| `tests/integration/tools/create-index.test.ts` | 6 / 0 failed | verde | ~60ms |
| `tests/integration/tools/drop-index.test.ts` | 7 / 0 failed | verde | ~100ms |
| `tests/integration/server.test.ts` (smoke 14 tools) | 3 / 0 failed | verde | ~620ms |
| **Subtotal integration F03-E06** | **44 novos** | verde | 9.99s |

### Suite completa (todas as fases)

| Metrica | Valor |
|---------|-------|
| Total de tests | 375 |
| Passou | 375 |
| Falhou | 0 |
| Ignorados | 0 |
| Duracao | 38.05s |

---

## Cobertura de modulos F03-E06

O vitest v8 omite do relatorio textual arquivos com 100% de statements — aparecem apenas arquivos com cobertura parcial.
Resultado verificado: arquivos ausentes do relatorio = 100% statements.

| Modulo | Statements | Branches | Funcs | Lines | Gate spec | Status |
|--------|-----------|----------|-------|-------|-----------|--------|
| `src/db/ddl-sql.ts` | **100%** | **98.18%** | **100%** | **100%** | >= 90% stmts | ACIMA |
| `src/db/catalog.ts` | **100%** | (nao reportado — 100%) | **100%** | **100%** | >= 95% | ACIMA |
| `src/db/errors.ts` | **100%** | **100%** | **100%** | **100%** | — | ACIMA |
| `src/tools/create-table.ts` | **100%** | **100%** | **100%** | **100%** | >= 80% | ACIMA |
| `src/tools/alter-table.ts` | **100%** | **100%** | **100%** | **100%** | >= 80% | ACIMA |
| `src/tools/create-index.ts` | **100%** | **100%** | **100%** | **100%** | >= 80% | ACIMA |
| `src/tools/drop-table.ts` | **100%** | **85.71%** | **100%** | **100%** | >= 80% | ACIMA |
| `src/tools/drop-index.ts` | **100%** | **90%** | **100%** | **100%** | >= 80% | ACIMA |
| **Global** | **87.7%** | **88.17%** | **87.5%** | **88.07%** | >= 78% | ACIMA |

**Observacao tecnica:** o relatorio de cobertura global em execucao isolada de apenas unit tests (sem integration) mostra `ddl-sql.ts` ausente da listagem. Isso e comportamento do vitest v8 com ESM — arquivos com cobertura 100% sao omitidos do display textual mas incluidos no calculo agregado. Confirmado pelo grupo `src/db = 96.81%` no run completo e pelas assertions dos summaries P01-P07.

---

## Invariante D46 — Preview NAO altera DDL: comprovacao por tool

| Tool | Test | Snapshot antes | Snapshot depois | Mecanismo de verificacao | Status |
|------|------|---------------|-----------------|--------------------------|--------|
| `create_table` | Test 2 (preview_t, confirm=false) | `tableExists('public','preview_t') = false` | `tableExists('public','preview_t') = false` | COUNT em `pg_class` (relkind='r') | COMPROVADO |
| `create_table` | Test 8 (preview idempotente extra) | `tableExists = false` | `tableExists = false` | idem | COMPROVADO |
| `alter_table` | Test 9 (add_column, confirm=false) | `getColumn('alterable','preview_col') = null` | `getColumn('alterable','preview_col') = null` | `pg_attribute` via `format_type` | COMPROVADO |
| `alter_table` | Test 10 (rename_column, confirm=false) | `name` existe, `ghost_name` = null | `name` ainda existe, `ghost_name` ainda null | idem | COMPROVADO |
| `alter_table` | Test 11 (set_default, confirm=false) | `default = "'active'::text"` | `default` inalterado | snapshot via `pg_get_expr` | COMPROVADO |
| `alter_table` | Test 4 (drop_column cascade, confirm=false) | `getColumn('alterable','id') != null` | `getColumn('alterable','id') != null` | idem | COMPROVADO |
| `drop_table` | Test 2 (standalone_t, confirm=false) | `tableExists('public','standalone_t') = true` | `tableExists('public','standalone_t') = true` | COUNT em `pg_class` | COMPROVADO |
| `drop_table` | Test 5 (with_view_t, confirm=false) | tabela ainda existe apos preview | tabela ainda existe apos preview | idem | COMPROVADO |
| `drop_table` | Test 7 (parents_t cascade, confirm=false) | tabela ainda existe | tabela ainda existe | idem | COMPROVADO |
| `create_index` | Test 2 (idx_idx_target_email, confirm=false) | `indexExists('public','idx_idx_target_email') = false` | `indexExists('public','idx_idx_target_email') = false` | COUNT em `pg_class` (relkind='i') | COMPROVADO |
| `drop_index` | Test 2 (regular, confirm=false) | `indexExists = true` | `indexExists = true` | EXISTS em `pg_catalog.pg_class` | COMPROVADO |
| `drop_index` | Test 4a (PK index, confirm=false) | PK index existe | PK index ainda existe | idem | COMPROVADO |
| `drop_index` | Test 5 (UNIQUE, confirm=false) | UNIQUE index existe | UNIQUE index ainda existe | idem | COMPROVADO |

**Todas as 5 tools provam a invariante com Postgres real.** Nenhuma preview muta DDL.

---

## Mapping spec DoD -> tests

| # | Requisito spec §2 / §5 | Arquivo de test | Test | Status |
|---|------------------------|-----------------|------|--------|
| 1 | `create_table` cria tabela com colunas tipadas, PK/FK/UNIQUE inline | `create-table.test.ts` | Tests 1,3,4,6 | COBERTO |
| 2 | `create_table` IF NOT EXISTS no-op | `create-table.test.ts` | Test 5 | COBERTO |
| 3 | `create_table` preview nao cria (D46) | `create-table.test.ts` | Tests 2, 8 | COBERTO |
| 4 | `create_table` tipo invalido rejeitado | `create-table.test.ts` | Test 7 | COBERTO |
| 5 | `alter_table` 5 actions discriminadas | `alter-table.test.ts` | Tests 1-8 | COBERTO |
| 6 | `alter_table` preview nao altera (D46) | `alter-table.test.ts` | Tests 4, 9, 10, 11 | COBERTO |
| 7 | `alter_table` discriminatedUnion rejeita invalida (Stop #5) | `alter-table.test.ts` | Test 12 | COBERTO |
| 8 | `drop_table` drop simples + dependencias + cascade | `drop-table.test.ts` | Tests 1, 3, 4 | COBERTO |
| 9 | `drop_table` preview lista FKs e views dependentes (Stop #4) | `drop-table.test.ts` | Tests 5, 7 | COBERTO |
| 10 | `drop_table` preview nao remove (D46) | `drop-table.test.ts` | Tests 2, 5, 7 | COBERTO |
| 11 | `drop_table` IF EXISTS no-op | `drop-table.test.ts` | Test 6 | COBERTO |
| 12 | `drop_table` sem cascade + dependencias = erro em execute | `drop-table.test.ts` | Test 4 | COBERTO |
| 13 | `create_index` simples, unique, composto, auto-name | `create-index.test.ts` | Tests 1, 3, 4, 5 | COBERTO |
| 14 | `create_index` preview nao cria (D46) | `create-index.test.ts` | Test 2 | COBERTO |
| 15 | `create_index` tabela inexistente = TABLE_NOT_FOUND | `create-index.test.ts` | Test 6 | COBERTO |
| 16 | `drop_index` drop normal + warning PK/UNIQUE | `drop-index.test.ts` | Tests 1, 4a, 5 | COBERTO |
| 17 | `drop_index` preview nao remove (D46) | `drop-index.test.ts` | Tests 2, 4a, 5 | COBERTO |
| 18 | `drop_index` IF EXISTS no-op | `drop-index.test.ts` | Test 3 | COBERTO |
| 19 | `drop_index` execute em PK = erro 2BP01 | `drop-index.test.ts` | Test 4b | COBERTO |
| 20 | `drop_index` INDEX_NOT_FOUND sem if_exists | `drop-index.test.ts` | Test 6 | COBERTO |
| 21 | `tools/list` retorna 14 tools em ordem alfabetica | `server.test.ts` | smoke tool list | COBERTO |
| 22 | `validateColumnType` aceita tipos validos | `ddl-sql.test.ts` | 6 tests de aceite | COBERTO |
| 23 | `validateColumnType` rejeita injecao SQL (Stop #1) | `ddl-sql.test.ts` | 4 tests de rejeicao + Stop #1 | COBERTO |
| 24 | `validateOnDelete` aceita 5 variants | `ddl-sql.test.ts` | 5 tests | COBERTO |
| 25 | `validateOnDelete` rejeita lowercase/invalidos | `ddl-sql.test.ts` | 3 tests | COBERTO |
| 26 | `buildCreateTable` 10+ casos (PK, FK, NOT NULL, DEFAULT, UNIQUE, IF NOT EXISTS, schema escaping) | `ddl-sql.test.ts` | 15 tests buildCreateTable | COBERTO |
| 27 | `buildAlterTable` 5 actions x 2 variants | `ddl-sql.test.ts` | 11 tests buildAlterTable | COBERTO |
| 28 | `buildDropTable` simples, cascade, if_exists | `ddl-sql.test.ts` | 4 tests | COBERTO |
| 29 | `buildCreateIndex` simples, unique, composto, custom, auto-name, truncado | `ddl-sql.test.ts` | 7 tests | COBERTO |
| 30 | `buildDropIndex` simples + if_exists | `ddl-sql.test.ts` | 2 tests | COBERTO |
| 31 | Stop #2: identifier injection escaping | `ddl-sql.test.ts` | 2 tests Stop #2 (buildCreateTable + buildAlterTable) | COBERTO |
| 32 | Stop #7: ordem de colunas preservada | `ddl-sql.test.ts` | Stop #7 test + integration test 6 (attnum) | COBERTO |
| 33 | `findDependentViews` retorna views/MVs dependentes | `catalog.test.ts` | 5 tests bloco novo | COBERTO |
| 34 | `findIndexDetails` retorna details PK/UNIQUE/normal/null | `catalog.test.ts` | 6 tests bloco novo | COBERTO |

---

## Stop conditions — status

| # | Stop condition | Comprovacao | Status |
|---|----------------|-------------|--------|
| 1 | Type injection bypass (`text; DROP TABLE--`) | `ddl-sql.test.ts`: "rejeita tipo com injecao de SQL (;)" + "rejeita tipo com comentario SQL (--)" + `create-table.test.ts` Test 7 (integration real) | BLOQUEADO |
| 2 | Identifier injection via schema/table/column | `ddl-sql.test.ts`: "Stop #2: schema e table com aspas internas" (buildCreateTable + buildAlterTable) — `"my""schema"."my""table"` correto | BLOQUEADO |
| 3 | Preview cria/altera/remove DDL real | Ver tabela D46 acima — comprovado em 13 pontos distintos com snapshots em Postgres real | BLOQUEADO |
| 4 | `drop_table` sem cascade nao mostra warning quando ha dependencias | `drop-table.test.ts` Test 5 prova `warnings.some(w => w.includes('DROP will fail'))` + menciona view `dependent_v` | BLOQUEADO |
| 5 | `alter_table` discriminatedUnion aceita action invalida | `alter-table.test.ts` Test 12 — `type:'bogus_action'` lanca erro Zod | BLOQUEADO |
| 6 | Cobertura `ddl-sql.ts` < 85% | 100% statements / 98.18% branches (gate: >= 90%) | BLOQUEADO |
| 7 | `create_table` ignora ordem de columns | `ddl-sql.test.ts` Stop #7 (aPos < bPos < cPos) + `create-table.test.ts` Test 6 (attnum 1,2,3,4,5,6 via pg_attribute) | BLOQUEADO |

**Todas as 7 stop conditions estao bloqueadas (nenhuma foi ativada).**

---

## Desvios documentados — qualidade dos tests

### Desvio 1: `catalog.ts` bugfix `findDependentViews` ORDER BY

**Contexto:** P01 implementou `ORDER BY n.nspname, c.relname` em SELECT DISTINCT. Postgres rejeita ORDER BY por aliases de tabela (nao aliases de coluna) em SELECT DISTINCT — erro `ORDER BY expressions must appear in select list`. Fix aplicado em P04: `ORDER BY schema, name` (aliases de coluna definidos no SELECT).

**Qualidade do test:** O unit test em `catalog.test.ts` para `findDependentViews` nao detectaria esse bug — usa mock do `query()`. O bug so era visivel contra Postgres real.

**Comprovacao via test integration real:** `drop-table.test.ts` Test 5 ("preview lista view dependente") chama `findDependentViews` contra Postgres 16 real e verifica que `dependent_v` aparece nos warnings. Esse test teria falhado se o ORDER BY ainda estivesse errado. **Desvio adequadamente coberto por test integration.** O unit test continua valido para verificar parametros e SQL markers — incapaz de detectar o bug de alias por design (usa mock).

### Desvio 2: `errors.ts` mapping `2BP01 -> CONSTRAINT_VIOLATION`

**Contexto:** P06 adicionou `'2BP01': { code: 'CONSTRAINT_VIOLATION', message: (orig) => ... }` ao `PG_CODE_MAP` de `errors.ts`.

**Comprovacao via test:** `drop-index.test.ts` Test 4b (integration com Postgres real) verifica:
```typescript
expect(data?.pgCode).toBe('2BP01');
expect(data?.code).toBe('CONSTRAINT_VIOLATION');
```
O teste usa `McpError` real lancado pelo execute de `DROP INDEX` em PK constraint. Postgres 16 retorna `2BP01` (`dependent_objects_still_exist`) que e capturado por `wrapDbError` e mapeado para `CONSTRAINT_VIOLATION`.

**Qualidade:** Test meaningful — verifica tanto o `pgCode` raw quanto o `code` semantico no `err.data`. Nao apenas `.toBeDefined()`. **Desvio adequadamente coberto e testado com Postgres real.**

---

## Analise de qualidade dos tests

### Assertivas meaningful vs. ceremony

**ddl-sql.test.ts:** Assertivas concretas em SQL gerado — ex.:
- `expect(sql).toBe('CREATE TABLE "public"."t" ("id" integer)')` — string exata
- `expect(sql).toContain('PRIMARY KEY ("a", "b")')` — clausula composta
- `expect(sql).not.toMatch(/"a" integer PRIMARY KEY/)` — negacao precisa
- Posicoes relativas verificadas: `aPos < bPos < bPos < cPos` (Stop #7)

**catalog.test.ts (blocos novos):** Assertivas de SQL markers — `pg_depend`, `pg_rewrite`, `deptype = 'n'`, `$1::oid`. Evita false-confidence de refactoring silencioso.

**Integration tests:** Snapshots via system catalog (`pg_class`, `pg_attribute`, `pg_constraint`, `pg_index`, `pg_get_indexdef`) — nao apenas `mode === 'preview'`, mas prova real no Postgres.

**Problema menor identificado:**
- `alter-table.test.ts` Test 12 (discriminatedUnion) verifica `err.message.toBeDefined()` ao inves de checar que a mensagem menciona `bogus_action` ou `type`. Funcional mas assertiva fraca — qualquer erro seria aceito. Classifica como nice-to-have melhorar para `expect(err.message).toMatch(/bogus_action|invalid_literal/)`.

### Determinismo

Todos os tests de integration usam `beforeEach` para recriar o estado do banco — nenhum depende de estado externo ou tempo. Unit tests usam mocks com `mockReset()` em `beforeEach`. **Totalmente determinisicos.**

### Over-mocking

`catalog.test.ts` mock de `query()` e apropriado — isola logica de mapeamento da conectividade Postgres. Os integration tests complementam com Postgres real. Divisao correta de responsabilidades.

---

## Gaps criticos

Nenhum.

---

## Gaps importantes

Nenhum.

---

## Gaps nice-to-have

| # | Arquivo | Combinacao nao testada | Impacto | Classificacao |
|---|---------|----------------------|---------|---------------|
| N1 | `drop-table.ts` linha 64-76 | `if_exists=true` + tabela inexistente + `confirm=false` (preview) — branch `tableOid !== null` == false no preview | Branch nao coberto (2 de 7 branches = 85.71%). Comportamento correto: preview retorna warnings vazios sem buscar dependencias | Nice-to-have |
| N2 | `drop-index.ts` linha 45 | `if_exists=true` + indice inexistente + `confirm=false` (preview) — branch `details !== null` == false no preview | Branch nao coberto (1 de 10 branches = 90%). Comportamento correto: preview retorna warnings vazios | Nice-to-have |
| N3 | `alter-table.test.ts` Test 12 | Assertiva `err.message.toBeDefined()` fraca — aceita qualquer erro | Zod discriminatedUnion ja esta provado; so a assertiva e imprecisa | Nice-to-have |
| N4 | `drop_index` race condition | Sem test para race entre preview e execute quando indice e dropado entre os dois | Improvavel em dev/local; documentado em decisions.md como risco aberto | Nice-to-have |
| N5 | Postgres 13/14/15 | Apenas PG_VERSION=16 testado | Escopo v1 aceito; F04 amplia a matriz | Nice-to-have |
| N6 | Preview com `if_exists=true` + tabela inexistente em `drop_table` retorna aviso? | Falta test de UX para este caso — atualmente preview retorna warnings=[] silenciosamente | UX minor — nao e bug | Nice-to-have |

---

## Observacoes finais

1. **Cobertura de branches de `drop-table.ts` (85.71%)** esta acima do gate de 80% — os branches uncovered sao combinacoes de `if_exists=true` + objeto inexistente + preview simultaneamente. Nao sao caminhos criticos de seguranca.

2. **`findDependentViews` ORDER BY bugfix** foi corretamente detectado e corrigido durante a execucao. O test integration de `drop-table.test.ts` Test 5 serve como regression test para esse bug — qualquer regressao no ORDER BY quebraria a query contra Postgres real.

3. **`errors.ts` mapping `2BP01`** e o unico desvio de escopo que adiciona codigo de producao fora dos 5 arquivos planejados, mas esta completamente coberto por test real em Test 4b de `drop-index.test.ts`. A addicao e minimal (1 linha em `PG_CODE_MAP`) e necessaria para UX correta.

4. **375 tests verde** — suite completa sem regressoes em F01 + F02 + F03.

5. **PRD MUST v1 concluido** — 14 tools registradas, ordem alfabetica confirmada via smoke test.
