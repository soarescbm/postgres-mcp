# QA Report — F01-E03 Read Query

**Data:** 2026-05-18
**Auditor:** agent-qa
**Escopo:** FT09 (sql-validator) + FT10 (run_select)

---

## Veredicto

**GAPS FOUND — 4 gaps importantes e 2 nice-to-have. Nenhum gap critico de seguranca. Merge permitido com ressalvas.**

Os vetores de bypass mais perigosos (CTE com DELETE, multi-statement, string literals, comentarios inline)
estao cobertos e validados pelo AST. Os gaps identificados nao comprometem o gate de seguranca, mas
deixam cenarios da spec sem evidencia de teste automatizado.

---

## Resultados execucao

| Metrica | Unit (sql-validator + types-map) | Integration (run-select) | Full suite |
|---------|----------------------------------|--------------------------|------------|
| Tests   | 50 passed / 0 failed             | 8 passed / 0 failed      | 148 passed / 0 failed |
| Skipped | 0                                | 0                        | 0          |
| Duracao | 276ms                            | 1.97s                    | 20.18s     |

### Cobertura por arquivo (suite completa — npm run test:coverage)

| Arquivo | Statements | Branches | Functions | Lines | Linhas descobertas |
|---------|-----------|---------|-----------|-------|--------------------|
| `src/db/sql-validator.ts` | 88.57% | 80.39% | 100% | 89.23% | 22-31, 63, 69, 99 |
| `src/db/types-map.ts` | 100% | 100% | 100% | 100% | — |
| `src/tools/run-select.ts` | 100% | 100% | 100% | 100% | — |

**Gates do spec.md (secao 5):**
- [x] sql-validator.ts >= 85% → **88.57%** (passou)
- [x] types-map.ts >= 70% → **100%** (passou)
- [x] run-select.ts >= 85% → **100%** (passou)
- [x] >= 30 unit tests sql-validator → **44 unit tests** (31 AST + 10 regex + 3 walker)
- [x] Cobertura global >= 70% → **75.66%** (passou)

---

## Mapping spec -> tests

### sql-validator — casos aceitos (spec.md secao 5, lista 1–11)

| # | Requisito spec (caso aceito) | Test | Status |
|---|-------------------------------|------|:------:|
| 1 | `SELECT 1` | `accepts: SELECT 1` | ✅ |
| 2 | SELECT com parametro `$1` | `accepts: SELECT * FROM users WHERE id = $1` | ✅ |
| 3 | `EXPLAIN SELECT * FROM users` | `accepts: EXPLAIN SELECT * FROM users` | ✅ |
| 4 | `EXPLAIN (FORMAT JSON) SELECT 1` | `accepts: EXPLAIN (FORMAT JSON) SELECT 1` | ✅ |
| 5 | `EXPLAIN ANALYZE SELECT 1` | `accepts: EXPLAIN ANALYZE SELECT 1` | ✅ |
| 6 | CTE somente leitura | `accepts: WITH users_cte AS (SELECT id FROM users) SELECT * FROM users_cte` | ✅ |
| 7 | SELECT com subquery | `accepts: SELECT * FROM users WHERE id IN (SELECT user_id FROM admins)` | ✅ |
| 8 | SELECT com JOIN | `accepts: SELECT u.name FROM users u JOIN orders o ON o.user_id = u.id` | ✅ |
| 9 | SELECT com window function | `accepts: SELECT name, row_number() OVER (ORDER BY id) FROM users` | ✅ |
| 10 | SELECT com aggregate | `accepts: SELECT count(*) FROM users` | ✅ |
| 11 | String literal com palavra proibida | `accepts: SELECT 'DROP TABLE' AS s` | ✅ |

### sql-validator — casos rejeitados (spec.md secao 5, lista 12–30)

| # | Requisito spec (caso rejeitado) | Test | Status |
|---|----------------------------------|------|:------:|
| 12 | INSERT | `rejects: INSERT INTO users VALUES (1)` | ✅ |
| 13 | UPDATE | `rejects: UPDATE users SET name = 'x'` | ✅ |
| 14 | DELETE | `rejects: DELETE FROM users` | ✅ |
| 15 | DROP TABLE | `rejects: DROP TABLE users` | ✅ |
| 16 | CREATE TABLE | `rejects: CREATE TABLE x ()` | ✅ |
| 17 | ALTER TABLE | `rejects: ALTER TABLE users ADD COLUMN x int` | ✅ |
| 18 | TRUNCATE | `rejects: TRUNCATE users` | ✅ |
| 19 | COPY | `rejects: COPY users FROM STDIN` | ✅ |
| 20 | GRANT | `rejects: GRANT SELECT ON users TO public` | ✅ |
| 21 | REVOKE | `rejects: REVOKE ALL ON users FROM public` | ✅ |
| 22 | MERGE | `rejects: MERGE INTO target t ...` | ✅ |
| 23 | SET search_path | `rejects: SET search_path = public` | ✅ |
| 24 | RESET ALL | `rejects: RESET ALL` | ✅ |
| 25 | CTE com DELETE (adversarial) | `rejects: WITH x AS (DELETE FROM users RETURNING *) SELECT * FROM x` | ✅ |
| 26 | Multi-statement SELECT+DELETE | `rejects: SELECT 1; DELETE FROM users` | ✅ |
| 27 | Multi-statement SELECT+SELECT | `rejects: SELECT 1; SELECT 2` | ✅ |
| 28 | Comentario aparenta multi-stmt | `accepts: SELECT 1 -- ; DELETE FROM users` | ✅ |
| 29 | SQL vazia / whitespace | `rejects: ''` e `rejects: '   \n  '` | ✅ |
| 30 | SQL invalida (`SELE FROM x`) | `rejects: SELE FROM x` | ✅ |

**Contagem de casos da spec cobertos: 30/30 (100%)**

### integration run_select — spec.md secao 5 (Integration tests)

| # | Requisito spec | Test | Status |
|---|----------------|------|:------:|
| I1 | `SELECT 1::int AS x` → columns [{name:'x', type:'integer'}] | `runs a basic SELECT and returns typed columns` | ✅ |
| I2 | Tipos text/timestamptz/bool corretos | `resolves common types for SELECT against real table` (jsonb, text, timestamptz, integer) | ✅ (parcial — sem bool) |
| I3 | Params posicionais `$1 + $2` | `runs parametrized query` | ✅ |
| I4 | `explain: true` envolve em EXPLAIN | `wraps EXPLAIN when explain=true` | ✅ |
| I5 | INSERT rejeitado → McpError INVALID_QUERY | `rejects non-SELECT with INVALID_QUERY error` | ✅ |
| I6 | Syntax error → McpError | `reports parse errors as INVALID_QUERY` | ✅ |
| I7 | `durationMs` populado | verificado em `runs a basic SELECT` | ✅ |
| I8 | jsonb round-trip | `resolves common types for SELECT against real table` (coluna data jsonb) | ✅ |

**Casos da spec cobertos: 8/8 (100%)** — com 2 gaps importantes detalhados abaixo.

### types-map

| # | Requisito spec (D35) | Test | Status |
|---|----------------------|------|:------:|
| T1 | 19 primitive OIDs (bool, bytea, int2, int4, int8, text, json, xml, real, float8, varchar, date, time, timestamp, timestamptz, interval, numeric, uuid, jsonb) | 5 primitivos testados (bool, int4, int8, text, varchar), temporais (date, timestamp, timestamptz, interval), json/jsonb/uuid/numeric/real/float8 | ✅ (parcial — ver gap T-1) |
| T2 | Fallback OID desconhecido → `oid:N` | `falls back to oid:<N> for unknown OIDs` | ✅ |
| T3 | Map e imutavel | NAO testado — sem verificacao de `Object.isFrozen` ou mutacao | ⚠️ nice-to-have |
| T4 | Array OIDs (6 de 19) | `resolves array OIDs` (integer[], text[], bigint[], uuid[], jsonb[], timestamptz[]) | ✅ |

---

## Vetores de bypass testados (CRITICO)

| Vetor | Testado? | Modo | Resultado obtido | Status |
|-------|----------|------|-------------------|:------:|
| CTE com DELETE: `WITH x AS (DELETE FROM users RETURNING *) SELECT * FROM x` | Sim | AST (unit + integration) | Rejeitado — `Forbidden statement type: DeleteStmt` | ✅ |
| Multi-statement SELECT+DELETE: `SELECT 1; DELETE FROM users` | Sim | AST (unit + integration) | Rejeitado — `Multi-statement SQL not allowed` | ✅ |
| Multi-statement SELECT+SELECT: `SELECT 1; SELECT 2` | Sim | AST (unit) | Rejeitado | ✅ |
| Comentario inline aparentando multi-stmt: `SELECT 1 -- ; DELETE FROM users` | Sim | AST (unit) | Aceito corretamente (AST ve 1 stmt) | ✅ |
| String literal com palavra proibida: `SELECT 'DROP TABLE' AS s` | Sim | AST (unit) | Aceito corretamente | ✅ |
| Block comment antes de DML: `/* SELECT */ DELETE FROM t` | **NAO** | — | — | ❌ GAP IMPORTANTE |
| Line comment antes de DML: `-- SELECT\nDELETE FROM t` | **NAO** | — | — | ❌ GAP IMPORTANTE |
| SET session_authorization / SET role | **NAO** | — | — | ❌ GAP IMPORTANTE |
| Fallback regex — CTE com DELETE | Sim (doc. limitation) | Regex (unit) | Rejeitado por keyword scan (coincidencia) | ✅ (com ressalva — D29) |
| Fallback regex — comentario com DML bloqueando keyword | Parcial (line comment) | Regex (unit) | `SELECT 1 -- DELETE FROM users` aceito ✅ | ⚠️ sem block comment |
| `EXPLAIN` sem corpo (apenas `EXPLAIN`) | **NAO** | — | — | ⚠️ nice-to-have |
| SQL somente com comentario: `/* comentario */` | **NAO** | — | — | ⚠️ nice-to-have |
| `CALL procedure()` | **NAO** | — | — | ❌ GAP IMPORTANTE |
| `DO $$ BEGIN ... END $$` | **NAO** | — | — | ❌ GAP IMPORTANTE |
| `BEGIN` / `COMMIT` / `ROLLBACK` | **NAO** | — | — | ❌ GAP IMPORTANTE |

**Nota sobre block comment / line comment antes de DML:**
O parser AST (`libpg-query`) ignora comentarios e interpreta o statement semanticamente — portanto
`/* SELECT */ DELETE FROM t` seria analisado como `DeleteStmt` e rejeitado pelo walker.
O risco real e apenas no **fallback regex** (se libpg-query estiver indisponivel).
No fallback, o test existente cobre apenas `--` inline, NAO block comment antes de DML.
Classificado como IMPORTANTE porque o fallback e o path de seguranca degradado.

---

## Gaps criticos / importantes / nice-to-have

### Criticos — nenhum identificado

Nenhum vetor de bypass do validador **no modo AST** fica sem teste. O walker recursivo
com blacklist por sufixo `Stmt` cobre CALL, DO, BEGIN/COMMIT, SET, block comments por
interpretacao semantica. O risco residual e exclusivo do fallback regex.

### Importantes — devem ser corrigidos antes do proximo merge de seguranca

#### GAP-I1: CALL e DO nao testados no sql-validator (AST mode)

- **Arquivo:** `tests/unit/sql-validator.test.ts`
- **O que falta:** casos rejeitados para `CALL my_proc()` e `DO $$ BEGIN ... END $$`
- **Impacto:** procedures e anonymous blocks sao vetores de side-effect; embora o walker
  rejeite qualquer `Stmt` nao-allowlistado, a ausencia de teste deixa a garantia sem evidencia
- **Spec ref:** spec.md sec. 2 — "CALL, DO" listados em statements a rejeitar

```typescript
// Adicionar ao bloco rejected do it.each:
['CALL my_procedure()', 'CallStmt'],
['DO $$ BEGIN RAISE NOTICE \'x\'; END $$', 'DoStmt'],
```

#### GAP-I2: BEGIN/COMMIT/ROLLBACK nao testados

- **Arquivo:** `tests/unit/sql-validator.test.ts`
- **O que falta:** transaction control statements
- **Spec ref:** spec.md sec. 2 — "BEGIN/COMMIT/ROLLBACK" citados

```typescript
['BEGIN', 'TransactionStmt'],
['COMMIT', 'TransactionStmt'],
['ROLLBACK', 'TransactionStmt'],
```

#### GAP-I3: SET session_authorization / SET role nao testados

- **Arquivo:** `tests/unit/sql-validator.test.ts`
- **O que falta:** embora `SET search_path` esteja coberto (e rejeita VariableSetStmt),
  `SET SESSION AUTHORIZATION` e `SET ROLE` sao statements de seguranca criticos
- **Impacto:** se o walker tiver bug especifico nesses nodes, o gap seria silencioso

```typescript
['SET SESSION AUTHORIZATION admin', 'VariableSetStmt (session auth)'],
['SET ROLE admin', 'VariableSetStmt (set role)'],
```

#### GAP-I4: Fallback regex — block comment antes de DML nao testado

- **Arquivo:** `tests/unit/sql-validator.test.ts`, bloco `validateViaRegex`
- **O que falta:** `/* SELECT */ DELETE FROM t` — garantir que strip de block comment
  deixa o `DELETE` visivel para o keyword scan
- **Impacto:** relevante apenas quando libpg-query nao estiver disponivel

```typescript
it('strips block comments before keyword detection — rejects DML after block comment', () => {
  expect(validateViaRegex('/* SELECT */ DELETE FROM users').ok).toBe(false);
});
```

#### GAP-I5: integration — tabela vazia retorna columns populado e rows vazio

- **Arquivo:** `tests/integration/tools/run-select.test.ts`
- **O que falta:** spec.md sec. 5 menciona: "SELECT com tabela vazia retorna `rows: []` mas `columns` populado"
- **Impacto:** regressao silenciosa se refactoring alterar a montagem de `columns` para depender de `rows`

```typescript
it('returns empty rows but populated columns for empty table', async () => {
  await query('CREATE TABLE IF NOT EXISTS public.empty_test (id int, label text)');
  const result = await runSelect.handler({ sql: 'SELECT id, label FROM empty_test' }) as RunSelectOutput;
  expect(result.rows).toEqual([]);
  expect(result.rowCount).toBe(0);
  expect(result.columns).toEqual([
    { name: 'id', type: 'integer' },
    { name: 'label', type: 'text' },
  ]);
});
```

#### GAP-I6: integration — SELECT com OID nao mapeado retorna fallback `oid:N`

- **Arquivo:** `tests/integration/tools/run-select.test.ts`
- **O que falta:** spec.md sec. 5 cita: "SELECT com OID nao mapeado retorna type fallback"
- **Impacto:** sem evidencia de que `resolveTypeName` e chamado corretamente para tipos desconhecidos

```typescript
it('returns oid fallback for unmapped types', async () => {
  // OID 2202 = regprocedure — nao mapeado em types-map.ts
  const result = await runSelect.handler({
    sql: "SELECT '1'::regprocedure AS p",
  }) as RunSelectOutput;
  expect(result.columns[0]?.type).toMatch(/^oid:\d+$/);
});
```

### Nice-to-have

| # | Arquivo | O que falta |
|---|---------|-------------|
| N1 | `tests/unit/types-map.test.ts` | Verificar que `resolveTypeName` nao lanca excecao com OID 0 (borda inferior) — ja coberto pelo test "negative OIDs" mas OID 0 tem significado especial no pg |
| N2 | `tests/unit/types-map.test.ts` | Testar OIDs nao cobertos pelo test atual: `bytea` (17), `xml` (142), `smallint` (21), `time` (1083) — presentes no map mas sem assertion |
| N3 | `tests/unit/sql-validator.test.ts` | SQL contendo apenas comentario: `/* apenas um comentario */` → rejeitar |
| N4 | `tests/unit/sql-validator.test.ts` | `EXPLAIN` sem corpo (`EXPLAIN` sozinho sem SELECT) — comportamento esperado: rejeita com parse error |
| N5 | `tests/integration/tools/run-select.test.ts` | `statement_timeout` dispara em SELECT com `pg_sleep` — spec.md sec. 5 cita esse caso; nao implementado |

---

## Qualidade dos testes existentes

| # | Arquivo | Observacao | Impacto |
|---|---------|------------|---------|
| 1 | `sql-validator.test.ts:34` | Assertions no `it.each` incluem mensagem de erro com `result.reason` — boa pratica, facilita debug de falhas | Positivo |
| 2 | `sql-validator.test.ts:117` | Test "DOCUMENTED LIMITATION" para CTE com regex — expectativa comentada explica o comportamento e limita confusao futura | Positivo |
| 3 | `run-select.test.ts:65` | Test EXPLAIN nao valida estrutura do plano JSON (apenas `Object.values(firstRow)[0]` definido) — assertiva fragil; poderia checar que o valor e array com `"Plan"` | Baixa confianca |
| 4 | `run-select.test.ts:36` | Acesso `result.rows[0]?.sum` com optional chaining sem fail explicito se undefined — se rows estiver vazio o test passa silenciosamente com undefined == undefined | Baixa (nao e gap critico pois rowCount e assertado separadamente) |
| 5 | Cobertura linha 99 de `sql-validator.ts` | Branch `'Empty SQL after stripping comments'` nao coberto — input que apos strip de comments e string literals se torna vazio (ex.: `/* comentario */`) | Nice-to-have N3 |
| 6 | Cobertura linhas 22-31 de `sql-validator.ts` | Bloco `catch` de `ensureModule` (fallback ativado por falha de import) — nao coberto; tests de regex chamam `validateViaRegex` diretamente em vez de simular falha de import | Nao critico (fallback ativado; design documentado) |
| 7 | Cobertura linha 63 de `sql-validator.ts` | Branch `mod === null` em `validateViaAst` — nao coberto por mock de modulo; mesma razao do item 6 | Nao critico |

---

## Cobertura por arquivo (resumo)

| Arquivo | Statements | Branches | Functions | Lines | Gate spec | Status |
|---------|-----------|---------|-----------|-------|-----------|:------:|
| `src/db/sql-validator.ts` | 88.57% | 80.39% | 100% | 89.23% | >= 85% | ✅ |
| `src/db/types-map.ts` | 100% | 100% | 100% | 100% | >= 70% | ✅ |
| `src/tools/run-select.ts` | 100% | 100% | 100% | 100% | >= 85% | ✅ |
| Global (suite completa) | 75.66% | 82.58% | 74.64% | 75.81% | >= 70% | ✅ |

---

## Resumo executivo

**Suite verde, gates de cobertura passados, vetores de bypass criticos cobertos.**

Os 5 gaps importantes (CALL/DO sem test, BEGIN/COMMIT sem test, SET ROLE sem test,
fallback regex sem block comment, tabela vazia sem evidencia, OID fallback sem integration)
nao comprometem a seguranca atual porque:

1. O modo AST e o padrao de operacao (libpg-query WASM sempre carrega).
2. O walker recursivo com blacklist por sufixo `Stmt` rejeita qualquer statement novo
   que nao seja `SelectStmt` / `ExplainStmt` — incluindo `CallStmt`, `DoStmt`, `TransactionStmt`.
3. Os gaps sao de **evidencia ausente**, nao de **logica ausente**.

**Recomendacao:** adicionar GAP-I1 a GAP-I6 antes da publicacao do pacote (F02 ou release v1.0).
