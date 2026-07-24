# Quick Mode — F02-E05 Review Fixes (HIGH + 2 MED)

**Executado em:** 2026-05-24
**Status:** ✅ COMPLETE
**Origem:** code-review F02-E05 (1 HIGH + 2 MED + 3 LOW) + qa-report F02-E05 (1 importante)

## Estrategia: fix HIGH no root (resolve MED #2 simultaneamente)

O HIGH e o MED #2 sao a mesma divida tecnica vista por angulos diferentes:
- **HIGH:** bug de calculo de `nSetParams` filtrando null incorretamente
- **MED #2:** regex `/\$(\d+)/g` fragil para evolucao do builder

Ambos existem porque o `whereSql` exportado por `buildUpdateSql` era **offset** ($N+1..$M), exigindo renumeracao no handler. **Solucao:** refatorar `buildUpdateSql` para expor `whereSql` ja **standalone** ($1..$M) — handler usa direto, regex desaparece, bug some no root.

## Mudancas aplicadas

### Codigo (2 arquivos)
1. **`src/db/dml-sql.ts`** — `buildUpdateSql` agora chama `buildWhereClause` duas vezes:
   - Uma com `startIndex = setParams.length + 1` (offset) — usado para embutir o WHERE no UPDATE statement
   - Outra com `startIndex = 1` (standalone) — exposto no retorno como `whereSql`/`whereParams`
   - Cost: O(N) extra, trivial. Sem regex em lugar nenhum.
   - JSDoc atualizado documentando o contrato (whereSql standalone)

2. **`src/tools/update-rows.ts`** — handler simplificado:
   - Removido bloco de calculo `nSetParams` (~7 linhas)
   - Removida chamada `.replace(/\$(\d+)/g, ...)`
   - `preview` agora passa `built.whereSql` direto para `estimateAffected`
   - Comentario simplificado

### Testes (3 arquivos)
3. **`tests/unit/dml-sql.test.ts`** — duas atualizacoes:
   - Teste existente em line 96: `$2` → `$1` (whereSql agora standalone). Comentario atualizado.
   - Teste de offset em line 191: agora verifica AMBOS — SQL completo com offset interno (`SET $1,$2 WHERE $3`) E whereSql standalone (`$1`)
   - Novo teste de regressao: `set: { deleted_at: null, archived: null }` + `where: { id: 7 }` → SQL com `$1,$2,$3`, whereSql standalone `$1`, whereParams independente de setParams

4. **`tests/integration/tools/update-rows.test.ts`** — novo teste de regressao do bug HIGH:
   ```
   preview com SET all-null — estimatedRows correto (regressao bug HIGH F02-E05)
   ```
   Cenario `set: { status: null }, where: { name: 'Alice' }, confirm: false` agora retorna `mode: 'preview'`, `estimatedRows: 1` (antes do fix, lancaria Postgres bind mismatch).

5. **`tests/unit/catalog.test.ts`** — (MED #3) novo teste verifica filtros criticos do SQL de `findRequiredColumns`:
   ```
   SQL contem filtros criticos (attnotnull, attisdropped, $1::oid)
   ```
   Adiciona 4 assertions de `expect(sql).toContain(...)` — detecta refactor que remova qualquer filtro indispensavel.

## Verificacao

| Gate | Resultado | Antes |
|---|---|---|
| `npm run typecheck` | ✅ exit 0 | — |
| `npm run lint` | ✅ exit 0 | — |
| `npm run test:unit -- --run` | ✅ **168 unit tests** | 166 (+2: regressao buildUpdateSql + SQL filters catalog) |
| `PG_VERSION=16 npm run test:integration -- --run` | ✅ **97 integration tests**, 27.17s | 96 (+1: preview SET all-null) |
| **Total projeto** | **265 tests verde** | 262 (+3) |

Cobertura `src/db/dml-sql.ts` continua 100%. Cobertura `src/tools/update-rows.ts` deve manter ≥85% — agora com menos linhas (codigo simplificado).

## Itens nao aplicados (LOWs)

Deixados para F04 hardening (sem impacto funcional):
- **LOW #4:** `findRequiredColumns` chamada em execute path (warning desnecessario). Trivial: `input.confirm ? [] : await findRequiredColumns(oid)`.
- **LOW #5:** Branch `?? 0` em rowCount unreachable (invariante runtime).
- **LOW #6:** `update_rows`/`delete_rows` sem test de tabela inexistente proprio (herdam de `insert_row`).

## Decisoes implementadas

- **Fix no root, nao no handler:** resolve HIGH e MED #2 com 1 refactor — mais limpo arquitetonicamente. Alternative seria 1-line fix (`Object.keys` em vez de `filter(v !== null)`), mas mantinha regex frangil.
- **Sem versionamento de API:** `BuiltMutationSql.whereSql` mudou semantica (standalone em vez de offset). Tests precisaram atualizar. Como F02-E05 ainda nao foi released e e o unico caller, mudanca acceptable.
- **2 chamadas a `buildWhereClause`:** cost O(N) trivial. Alternativas com regex ou transformacao de string trariam de volta o problema que motivou o fix.

## Acumulado de fixes na sessao

| Fase | Findings aplicados |
|---|---|
| F01-E01 Foundation | 5 |
| F01-E02 Schema Tools | 4 |
| F01-E03 Read Query | 8 |
| F02-E04 Dry-Run Framework | 4 |
| **F02-E05 DML Tools** | **4** (HIGH + 2 MED + MED #3) |
| **Total acumulado** | **25 itens** |

## Proximo passo recomendado
👉 `/pwdev-code:verify F02-E05` — verdict formal (esperado APPROVED dado que o HIGH foi fechado no root)
👉 OU `/pwdev-code:design F03` — DDL tools (create_table/alter_table/drop_table/create_index/drop_index)
