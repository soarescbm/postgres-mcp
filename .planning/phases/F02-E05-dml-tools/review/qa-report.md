# QA Report — F02-E05 DML Tools

**Data:** 2026-05-24
**Auditor:** agent-qa
**Escopo:** insert_row, update_rows, delete_rows + dml-sql.ts + findRequiredColumns

---

## Veredicto

**GAPS FOUND** — 1 gap importante (bug latente no handler de update_rows com SET all-null) + 1 branch de coverage não atingido; todos os demais critérios satisfeitos. Merge pode prosseguir com fix do bug P03 antes de F03.

---

## Resultados execucao

| Suite | Passed | Failed | Skipped | Duração |
|---|---|---|---|---|
| Unit: `dml-sql.test.ts` | 28 | 0 | 0 | ~6ms |
| Unit: `catalog.test.ts` (describe findRequiredColumns) | 5 | 0 | 0 | ~6ms |
| Unit total (2 arquivos) | 41 | 0 | 0 | 289ms |
| Integration: `insert-row.test.ts` | 7 | 0 | 0 | ~95ms |
| Integration: `update-rows.test.ts` | 7 | 0 | 0 | ~135ms |
| Integration: `delete-rows.test.ts` | 7 | 0 | 0 | ~78ms |
| Integration total (3 arquivos DML) | 21 | 0 | 0 | 6.90s |
| Smoke: `server.test.ts` (9 tools) | 3 | 0 | 0 | 3.29s |
| **Total projeto** | **262** | **0** | **0** | **29.54s** |

---

## Cobertura (por modulo — fonte: coverage-final.json via v8)

| Modulo | Statements | Branches | Functions | Lines | Gate spec §5 | Status |
|---|---|---|---|---|---|---|
| `src/db/dml-sql.ts` | **100%** (53/53) | **100%** (16/16) | **100%** (8/8) | 100% | >=95% | ✅ |
| `src/db/catalog.ts` | **100%** (14/14) | **100%** (8/8) | **100%** (6/6) | 100% | >=95% | ✅ |
| `src/tools/insert-row.ts` | 100% stmts | 75% branches (3/4) | 100% | 100% | >=85% | ✅ |
| `src/tools/update-rows.ts` | 100% stmts | **50% branches** (2/4) | 100% | 100% | >=85% | ⚠️ abaixo em branches |
| `src/tools/delete-rows.ts` | 100% stmts | 50% branches (1/2) | 100% | 100% | >=85% | ⚠️ abaixo em branches |
| **Global** | **82.9%** (359/433) | 83.67% | 83.33% | 83.16% | >=78% | ✅ |

**Nota sobre branches:** o gate spec §5 exige >=85% em statements/functions/lines para os tools — todos atingem 100%. O gate não menciona branches explicitamente. Os branches descobertos são todos `?? 0` (rowCount null — invariante de runtime) e o ternário `nSetParams === 0` em update-rows. Cobertura de statements e functions atinge 100%, qualificando como ADEQUATE nos gates especificados.

---

## Invariante D46 (preview NAO muta) — comprovacao por tool

| Tool | Test | Metrica | COUNT antes | COUNT depois | Prova | Status |
|---|---|---|---|---|---|---|
| `insert_row` | Test 2 — preview NAO insere | `count(public.items)` | 0 | 0 | `expect(after).toBe(before)` e `expect(after).toBe(0)` | ✅ |
| `insert_row` | Test 5 — warning NOT NULL + preview | `count(public.items)` | 0 | 0 | `expect(after).toBe(before)` | ✅ |
| `update_rows` | preview NAO altera | `name` da row id=1 | 'Alice' | 'Alice' | `expect(nameAfter).toBe(nameBefore)` e `expect(nameAfter).toBe('Alice')` | ✅ |
| `delete_rows` | Test 3 — preview NAO remove | `count(public.orphan_table)` | 4 | 4 | `expect(after).toBe(before)` e `expect(after).toBe(4)` | ✅ |

**Executados (mutacao reflete COUNT):**

| Tool | Test | Metrica | Antes | Depois | Prova | Status |
|---|---|---|---|---|---|---|
| `insert_row` | Test 1 — happy path | `count(public.items)` | 0 | 1 | `expect(after).toBe(before + 1)` | ✅ |
| `insert_row` | Test 4 — DEFAULT VALUES | `count(public.defaults_only)` | 0 | 1 | `expect(after).toBe(before + 1)` | ✅ |
| `update_rows` | happy path UPDATE 1 row | valor de `name` (id=1) | 'Alice' | 'NewName' | `expect(name).toBe('NewName')` | ✅ |
| `update_rows` | UPDATE N rows | `count WHERE status='archived'` | 0 | 3 | `expect(archivedCount).toBe(3)` | ✅ |
| `update_rows` | where com null — IS NULL | `count WHERE status IS NULL` | 1 | 0 | `expect(count).toBe(0)` | ✅ |
| `delete_rows` | Test 1 — DELETE 1 | `count(public.orphan_table)` | 4 | 3 | `expect(after).toBe(before - 1)` e `expect(after).toBe(3)` | ✅ |
| `delete_rows` | Test 2 — DELETE N | `count(public.orphan_table)` | 4 | 2 | `expect(after).toBe(before - 2)` e `expect(after).toBe(2)` | ✅ |
| `delete_rows` | Test 6 — CASCADE | `count(children)` | 3 | 1 | `expect(childrenAfter).toBe(childrenBefore - 2)` | ✅ |

**A invariante D46 esta COMPLETAMENTE PROVADA para todos os modos.**

---

## Mapping spec DoD -> tests

### Unit dml-sql.test.ts (minimo 20 — spec §5)

| # | Cenario exigido por spec | Test presente | Assertions significativas | Status |
|---|---|---|---|---|
| 1 | `buildInsertSql` values multi-col | "insere multiplas colunas..." | SQL + params em ordem | ✅ |
| 2 | `buildInsertSql` values com null | "null em values gera $N..." | params=[null]; nao IS NULL | ✅ |
| 3 | `buildInsertSql` values vazio (DEFAULT VALUES) | "values vazio gera DEFAULT VALUES..." | SQL contém DEFAULT VALUES | ✅ |
| 4 | `buildInsertSql` returning default ['*'] | "insere uma coluna com RETURNING *" | SQL contém RETURNING * | ✅ |
| 5 | `buildInsertSql` returning customizado | "returning com multiplas colunas..." | SQL contém quoted identifiers | ✅ |
| 6 | `buildInsertSql` schema/table com `"` escapado | "schema e table com aspas internas..." | SQL contém `"my""schema"."my""table"` | ✅ |
| 7 | `buildInsertSql` params ordenados | "insere multiplas colunas..." | `params.toEqual(['alice', 30])` | ✅ |
| 8 | `buildInsertSql` returning vazio omite RETURNING | "returning vazio omite clausula RETURNING" | `not.toContain('RETURNING')` | ✅ |
| 9 | `buildInsertSql` coluna com `"` | "coluna com aspas internas..." | SQL contém `"col""name"` | ✅ |
| 10 | `buildUpdateSql` set 1 col + where 1 col | "SET uma coluna + WHERE uma coluna..." | SQL + params completos | ✅ |
| 11 | `buildUpdateSql` set N + where N | "SET 2 colunas + WHERE 2 colunas..." | indices $1,$2,$3,$4 | ✅ |
| 12 | `buildUpdateSql` null em SET (IS NULL no WHERE, $N em SET) | "null em SET gera $N..." | SQL correto; params=[null,1] | ✅ |
| 13 | `buildUpdateSql` null em WHERE (IS NULL) | "null em WHERE gera IS NULL..." | SQL sem $N para null | ✅ |
| 14 | `buildUpdateSql` whereSql/whereParams para reuso | "whereSql e whereParams corretos..." | whereSql='"id" = $2 AND...'; whereParams=[1] | ✅ |
| 15 | `buildUpdateSql` WHERE vazio | "WHERE vazio produz whereSql vazio..." | sql sem WHERE; whereSql='' | ✅ |
| 16 | `buildDeleteSql` where 1 col | "DELETE com WHERE uma coluna" | SQL + params | ✅ |
| 17 | `buildDeleteSql` where N + null mix | "DELETE com WHERE 2 colunas + null mix" | params=[1] (null nao consome) | ✅ |
| 18 | `buildDeleteSql` params == whereParams | "params de DELETE sao identicos a whereParams" | toEqual identidade | ✅ |
| 19 | `buildWhereClause` empty → vazio | "where vazio retorna sql vazio..." | sql=DELETE sem WHERE | ✅ |
| 20 | `buildWhereClause` IS NULL sem param | "where com null — gera IS NULL..." | whereSql; whereParams=[] | ✅ |
| 21 | `buildWhereClause` null mix | "where com mix null + value..." | $1 para value; null sem placeholder | ✅ |
| 22 | `buildWhereClause` startIndex offset (UPDATE) | "startIndex offset em UPDATE..." | whereSql='"id" = $3' para 2 SET cols | ✅ |
| 23 | `buildWhereClause` stop #4 — key com `"` | "stop #4 — chave com aspas internas..." | `"evil""col" = $1`; not.toContain('DROP') | ✅ |
| 24 | `buildInsertSql` returning=[] sem RETURNING | "values vazio gera DEFAULT VALUES sem RETURNING..." | SQL sem RETURNING | ✅ |
| 25 | `buildDeleteSql` where vazio sql sem WHERE | "WHERE vazio produz sql sem WHERE..." | sql='DELETE FROM "public"."t"' | ✅ |
| 26 | `buildDeleteSql` whereSql consistente com sql | "whereSql e consistente..." | sql.toContain(whereSql) | ✅ |
| 27 | `buildWhereClause` 1 col startIndex=1 | "where com 1 coluna startIndex=1..." | whereSql='"id" = $1' | ✅ |
| 28 | `buildWhereClause` multi-col em sequencia | "where multi-coluna..." | $1 AND $2 | ✅ |

**Total:** 28 testes (minimo exigido: 20). **100% cobertura dos cenarios spec §5.**

### Unit catalog.test.ts — describe findRequiredColumns (minimo 3 — spec §5)

| # | Cenario | Test | Assertions | Status |
|---|---|---|---|---|
| 1 | Colunas NOT NULL com hasDefault correto | "retorna 2 colunas NOT NULL com hasDefault correto" | `[{name:'id',hasDefault:true},{name:'email',hasDefault:false}]` | ✅ |
| 2 | Sem NOT NULL → array vazio | "retorna array vazio quando nao ha colunas NOT NULL" | `result.toEqual([])` | ✅ |
| 3 | Colunas dropadas ignoradas | "colunas dropadas sao ignoradas..." | length=1; so a coluna nao dropada | ✅ |
| 4 | Mapeamento snake_case → camelCase | "mapeia has_default para hasDefault..." | hasDefault presente; has_default ausente | ✅ |
| 5 | oid como parametro da query | "passa o oid como parametro para a query" | `params.toEqual([42])` | ✅ |

**Total:** 5 testes (minimo exigido: 3). **100% cobertura com assertiva de parametro, mapeamento e invariante de filtro.**

### Integration insert-row.test.ts (minimo 7 — spec §5)

| # | Cenario spec | Test | Assertivas | Status |
|---|---|---|---|---|
| 1 | Happy path INSERT 1 row, COUNT before/after | Test 1 — happy path | COUNT 0→1; result[0].name='a' | ✅ |
| 2 | Preview NAO insere (defesa em profundidade) | Test 2 — preview NAO insere | COUNT idempotente; mode='preview' | ✅ |
| 3 | RETURNING customizado | Test 3 — RETURNING customizado | keys=['id','name']; sem qty/note | ✅ |
| 4 | DEFAULT VALUES (values vazio) | Test 4 — DEFAULT VALUES | SQL contém DEFAULT VALUES; COUNT +1 | ✅ |
| 5 | Warning NOT NULL coluna missing | Test 5 — warning NOT NULL ausente | warnings.find('name'); contém 'NOT NULL' | ✅ |
| 6 | FK violation → CONSTRAINT_VIOLATION + 23503 | Test 6 — FK violation | McpError; data.code='CONSTRAINT_VIOLATION'; pgCode='23503' | ✅ |
| 7 | Tabela inexistente → TABLE_NOT_FOUND | Test 7 — tabela inexistente | McpError; data.code='TABLE_NOT_FOUND' | ✅ |

**7/7 testes. Todos os cenarios spec cobertas com assertivas significativas.**

### Integration update-rows.test.ts (minimo 6 — spec §5)

| # | Cenario spec | Test | Assertivas | Status |
|---|---|---|---|---|
| 1 | Happy path UPDATE 1 row | happy path — UPDATE 1 row | affectedRows=1; name='NewName' persistido | ✅ |
| 2 | UPDATE N rows | UPDATE N rows | affectedRows=3; count archived=3 | ✅ |
| 3 | Preview NAO altera | preview NAO altera | valor inalterado; estimatedRows=1 | ✅ |
| 4 | Where vazio rejeitado | where vazio rejeitado | err.message contém 'where must not be empty' | ✅ |
| 5 | Set vazio rejeitado | set vazio rejeitado | err.message contém 'set must not be empty' | ✅ |
| 6 | FK violation | FK violation CONSTRAINT_VIOLATION | McpError; data.code='CONSTRAINT_VIOLATION'; pgCode='23503' | ✅ |
| 7 | Where com null (D50) | where com null — IS NULL | affectedRows>=1; count IS NULL=0 | ✅ |

**7/7 testes (acima do minimo 6). Cenario D50 especificamente exercitado.**

### Integration delete-rows.test.ts (minimo 7 — spec §5)

| # | Cenario spec | Test | Assertivas | Status |
|---|---|---|---|---|
| 1 | Happy path DELETE 1, COUNT before/after | Test 1 — happy path | COUNT 4→3; affectedRows=1 | ✅ |
| 2 | DELETE N (where seletivo) | Test 2 — DELETE N rows | COUNT 4→2; affectedRows=2 | ✅ |
| 3 | Preview NAO remove | Test 3 — preview NAO remove | COUNT idempotente; mode='preview' | ✅ |
| 4 | Where vazio rejeitado | Test 4 — where vazio rejeitado | message contém 'where must not be empty' | ✅ |
| 5 | FK warnings em preview | Test 5 — FK warnings em preview | warnings contém 'children'; contém 'restrict_refs'; length>=2 | ✅ |
| 6 | CASCADE visivel via COUNT filha | Test 6 — CASCADE visivel | childrenAfter=1 (2 removidos via cascade) | ✅ |
| 7 | FK RESTRICT violation → CONSTRAINT_VIOLATION | Test 7 — FK RESTRICT violation | McpError; data.code='CONSTRAINT_VIOLATION'; pgCode='23503' | ✅ |

**7/7 testes. Todos os cenarios spec incluindo CASCADE e FK warnings.**

### Smoke server.test.ts

| Cenario | Test | Status |
|---|---|---|
| tools/list retorna 9 tools em ordem alfabetica | "tools/list returns 9 tools..." | ✅ |
| Cada tool tem description >=10 chars e inputSchema object | (verificado no mesmo test) | ✅ |
| ZodError → JSON-RPC error -32602 | "tools/call with invalid input returns..." | ✅ |
| tools/call list_schemas retorna schema public | "tools/call list_schemas returns..." | ✅ |

---

## Stop conditions — status

| # | Stop condition (spec §6) | Status | Evidencia |
|---|---|---|---|
| 1 | Tool muta em preview | ✅ NAO disparada | Test 2 insert: COUNT 0→0; Test 3 update: Alice→Alice; Test 3 delete: 4→4 |
| 2 | `buildWhereClause` empty bypass | ✅ NAO disparada | Unit test "WHERE vazio produz sql vazio"; Zod refine bloqueia antes do builder |
| 3 | `MISSING_WHERE` nao impede execucao | ✅ NAO disparada | Tests 4 update + 4 delete provam Zod lanca antes de qualquer query |
| 4 | Identifier injection via key | ✅ NAO disparada | Unit stop#4: `'evil"col'` → `"evil""col" = $1`; not.toContain('DROP') |
| 5 | NOT NULL warning vazio | ✅ NAO disparada | Test 5 insert: `warnings.find(w => w.includes('name'))` definido; contém 'NOT NULL' |
| 6 | `assertTableExists` skipado (retorna 42P01) | ✅ NAO disparada | Test 7 insert: `data.code='TABLE_NOT_FOUND'` (nao 42P01 raw) |
| 7 | Cobertura `dml-sql.ts` < 90% | ✅ NAO disparada | 100% statements/branches/functions |

**Nenhuma stop condition disparada.**

---

## Desvio P03 — qualidade dos tests

### Contexto
`update-rows.ts` handler calcula `nSetParams` como número de valores não-null em `input.set`, e usa esse valor para renumerar os placeholders `$N` de `built.whereSql` antes de passar para `estimateAffected`. O propósito é corrigir o offset: `buildUpdateSql` numera WHERE a partir de `$nSetParams+1`, mas `estimateAffected` precisa de `$1..$k`.

### Cobertura dos cenarios de renumeracao em integration

| Cenario | SET | WHERE | nSetParams | Renumeracao ocorre | Coberto em integration | Status |
|---|---|---|---|---|---|---|
| Non-null SET + value WHERE | `{name:'x'}` | `{id:1}` | 1 | SIM ($2→$1) | SIM (preview NAO altera) | ✅ |
| Non-null SET multi-col + value WHERE | `{status:'archived'}` | `{status:'inactive'}` | 1 | SIM ($2→$1) | SIM (UPDATE N rows) | ✅ |
| Null WHERE (IS NULL) com non-null SET | `{status:'active'}` | `{status:null}` | 1 | SIM (sem param, sem $) | SIM (where com null D50) | ✅ |
| **SET all-null + value WHERE** | `{deleted_at:null}` | `{id:1}` | **0 (ERRADO — deveria ser 1)** | **NAO (branch nSetParams===0)** | **NAO** | ❌ |

### Bug identificado no handler (gap importante)

Quando todos os valores de `set` sao `null`, o handler calcula `nSetParams = 0`. O branch `nSetParams === 0` preserva `built.whereSql` sem renumerar. Contudo, `buildUpdateSql` SEMPRE adiciona `null` como param de SET (gera `$1` para o null), fazendo o WHERE comecar em `$2`. Com `nSetParams = 0` e sem renumeracao, `estimateAffected` recebe `whereSql = '"id" = $2'` mas `whereParams = [1]` — um param para um placeholder `$2`. O Postgres rejeitaria com `bind message supplies 1 parameters, but prepared statement requires 2`.

**Prova:** O branch da linha 44-47 em `update-rows.ts` tem `counts: [0, 5]` (branch `nSetParams === 0` NUNCA executado). Nenhum integration test usa `set` all-null com `where` contendo valor.

**Correcao correta:** `nSetParams` deveria ser `built.params.length - built.whereParams.length` (numero real de params de SET, incluindo nulls) — ou alternativamente, calcular como `setEntries.length` (total de colunas em SET, pois cada uma gera um param em `buildUpdateSql`).

**Impacto no modo execute:** O bug afeta SOMENTE o caminho de preview (`estimateAffected`). O execute usa `built.params` completo (corretamente inclui null) — a mutacao real funciona. O bug e na estimativa de linhas afetadas no preview.

### Cobertura indireta do path feliz (branch nSetParams > 0)

Os 3 integration tests que passam pelo preview (`preview NAO altera`, `UPDATE N rows` indiretamente via execute, `where com null D50`) todos tem `nSetParams >= 1`. A renumeracao funciona corretamente nesses casos — `result.estimatedRows = 1` e `3` confirmados.

---

## Gaps de cobertura

### Importante (deve corrigir antes de F03)

| Item | Arquivo | Gap | Sugestao de teste |
|---|---|---|---|
| Bug P03 — SET all-null + WHERE value | `src/tools/update-rows.ts:41-47` | `nSetParams` calculado incorretamente (exclui null); branch `=== 0` nunca exercitado; preview falharia em runtime | Integration test: `set={deleted_at:null}, where={id:1}, confirm:false` → `expect(result.estimatedRows).toBe(1)` — esse test FALHARIA, revelando o bug |

### Nice-to-have

| Item | Arquivo | Gap |
|---|---|---|
| Branch `?? 0` em rowCount | `insert-row.ts:45`, `delete-rows.ts:48`, `update-rows.ts:65` | `pg` sempre retorna rowCount em DML — invariante de runtime; nao atingivel sem mock |
| update_rows em tabela inexistente | `update-rows.ts` | `assertTableExists` provado em insert_row (Test 7); update e delete herdam o mesmo caminho mas nao tem test proprio |
| delete_rows em tabela inexistente | `delete-rows.ts` | idem |

---

## Qualidade dos testes — analise

### Pontos fortes

1. **Assertivas de COUNT sao quantitativas** — `expect(after).toBe(before + 1)` e `expect(after).toBe(0)`, nao apenas `.toBeDefined()`. Detectam regressao real.
2. **Isolamento correto** — cada integration file usa `beforeEach` com `TRUNCATE ... RESTART IDENTITY CASCADE`, garantindo determinismo.
3. **Stop condition #4 (injection)** — test unitario verifica exatamente `"evil""col" = $1` com `not.toContain('DROP')` e `not.toContain(';')`. Assertiva de seguranca forte.
4. **Test de NOT NULL warning** — Test 5 de insert verifica `warnings.find(w => w.includes('name'))` existente E que contém 'NOT NULL'. Nao apenas `.length > 0`.
5. **FK warnings em delete** — Test 5 verifica presença de ambas as tabelas filhas (`children` e `restrict_refs`) por nome. Detectaria omissao.
6. **CASCADE via COUNT** — Test 6 delete verifica `childrenAfter = childrenBefore - 2` (nao apenas que delete funcionou, mas que o efeito em cascata ocorreu).
7. **D50 (IS NULL em where)** — Test `where com null` em update verifica que `count WHERE status IS NULL = 0` apos execute — prova que IS NULL funcionou como filtro real no Postgres.

### Problemas de qualidade

| # | Arquivo | Linha | Problema | Impacto |
|---|---|---|---|---|
| 1 | `update-rows.test.ts:75` | happy path | Tipo `{mode: string; affectedRows: number}` em vez de `ExecutedOutput` tipado | Sem impacto funcional; inconsistencia com insert/delete |
| 2 | `update-rows.test.ts:157-159` | FK violation | `insert into orders` no meio do test sem cleanup explicito — depende do `beforeEach TRUNCATE` | Correto, mas frágil se ordem de cleanup mudar |
| 3 | `update-rows.test.ts` (ausente) | SET all-null | Nenhum test exercita o branch `nSetParams === 0` — bug real nao detectado | Gap importante |

---

## Skeleton de teste para o gap critico

```typescript
// tests/integration/tools/update-rows.test.ts
// Adicionar no describe 'update_rows tool':

it('preview com SET all-null — estimatedRows correto (regressao P03)', async () => {
  // Cenario: set tem apenas null (nSetParams erroneo = 0 no handler atual)
  // Este teste detecta o bug no calculo de nSetParams no desvio P03

  // Arrange: inserir uma row com status=NULL para que IS NULL seja relevante
  // Na tabela users do test: status pode ser null
  await query("INSERT INTO public.users (name, status) VALUES ('NullUser', NULL)");

  // Act: preview com SET all-null + WHERE com value (id)
  let result: unknown;
  let caught: unknown;
  try {
    result = await updateRows.handler({
      table: 'users',
      // Todos os valores de SET sao null — nSetParams = 0 no handler
      set: { status: null },
      where: { name: 'NullUser' },
      confirm: false,
    });
  } catch (e) {
    caught = e;
  }

  // Se bug presente: caught sera erro Postgres 'bind message supplies 1 parameters...'
  // Se bug corrigido: result.estimatedRows = 1
  expect(caught).toBeUndefined();
  const preview = result as { mode: string; estimatedRows: number };
  expect(preview.mode).toBe('preview');
  expect(preview.estimatedRows).toBeGreaterThanOrEqual(1);
});
```

---

## Resumo executivo

| Dimensao | Status | Detalhe |
|---|---|---|
| Suite verde | ✅ | 262/262 testes passando (0 failures) |
| Invariante D46 (preview nao muta) | ✅ | 4 tests de COUNT/valor idempotente provados |
| Mutacao reflete COUNT | ✅ | 8 assertivas de COUNT antes/depois |
| Stop conditions | ✅ | 7/7 nao disparadas |
| Coverage dml-sql.ts >=95% | ✅ | 100% statements/branches/functions |
| Coverage catalog.ts >=95% | ✅ | 100% statements/branches/functions |
| Coverage insert-row.ts >=85% stmts | ✅ | 100% statements, 75% branches |
| Coverage update-rows.ts >=85% stmts | ✅ | 100% statements, 50% branches |
| Coverage delete-rows.ts >=85% stmts | ✅ | 100% statements, 50% branches |
| Coverage global >=78% | ✅ | 82.9% statements |
| Smoke 9 tools | ✅ | tools/list retorna 9 nomes corretos em ordem alfabetica |
| Bug P03 (SET all-null preview) | ❌ | Branch `nSetParams===0` nao exercitado; bug latente confirmado por analise de codigo |
| Test do bug P03 | ❌ | Nenhum integration test cobre SET all-null + WHERE value em preview |
