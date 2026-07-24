# Quick Mode — F01-E03 Review Fixes

**Executado em:** 2026-05-18
**Status:** ✅ COMPLETE
**Origem:** code-review F01-E03 (1 HIGH + 2 MED + 2 LOW) + qa-report F01-E03 (6 importantes)

## Mudancas aplicadas

### Codigo (2 arquivos)
1. **`src/db/sql-validator.ts`** — duas mudancas:
   - (HIGH #1) `FORBIDDEN_KEYWORDS` agora inclui `into`. Antes, `SELECT * INTO new_table FROM src` passava pelo fallback regex (AST ja rejeitava como `CreateTableAsStmt`).
   - (MED #3) warning de fallback reescrito. O exemplo antigo (`WITH x AS (DELETE...)`) era impreciso — o regex de fato captura `delete` keyword. Novo texto: "defense-in-depth safety net — install libpg-query for full AST validation".
2. **`src/db/types-map.ts`** — (LOW #4) adicionado `143: 'xml[]'` ao `ARRAY_OID_MAP`.

### Testes (2 arquivos)
3. **`tests/unit/sql-validator.test.ts`** — 9 novos casos:
   - AST rejected: `CALL my_procedure()`, `DO $$ ... $$`, `BEGIN`, `COMMIT`, `ROLLBACK`, `SET SESSION AUTHORIZATION evil_user`, `SET ROLE postgres`
   - Regex: `SELECT * INTO new_table FROM old_table` rejeitado (regression do HIGH #1)
   - Regex: `/* SELECT */ DELETE FROM t` rejeitado (gap I4 — block comment removido revela `DELETE` como first token)
4. **`tests/integration/tools/run-select.test.ts`** — 3 mudancas:
   - (LOW #5) `durationMs` agora valida `Number.isFinite(...)` + `>= 0` (antes so checava `typeof number`)
   - (GAP-I5) novo test: `CREATE TABLE empty_t(...)` + SELECT retorna `rows: []` com `columns: [{name:'id',type:'integer'}, {name:'label',type:'text'}]`
   - (GAP-I6) novo test: `SELECT '192.168.0.1'::inet AS ip` retorna `columns: [{name:'ip', type:'oid:869'}]` — prova fallback `oid:N` para tipos nao mapeados

## Verificacao

| Gate | Resultado | Antes |
|---|---|---|
| `npm run typecheck` | ✅ exit 0 | — |
| `npm run lint` | ✅ exit 0 (zero warnings) | — |
| `npm run test:unit -- --run` | ✅ **106 tests** passing em 8 files, 212ms | 97 (+9) |
| `PG_VERSION=16 npm run test:integration -- --run --no-file-parallelism` | ✅ **53 tests** passing em 10 files, 19.24s | 51 (+2) |
| **Total** | **159 tests verde (106 unit + 53 integration)** | 148 (+11) |

## Vetores agora cobertos por evidencia

| Vetor | Antes | Depois |
|---|---|---|
| `SELECT INTO` no fallback regex | bypass ✗ | rejeitado + test |
| `CALL my_procedure()` (AST) | rejeitado, sem test | rejeitado + test |
| `DO $$ ... $$` (AST) | rejeitado, sem test | rejeitado + test |
| `BEGIN`/`COMMIT`/`ROLLBACK` (AST) | rejeitado, sem test | rejeitado + test |
| `SET SESSION AUTHORIZATION` / `SET ROLE` (AST) | rejeitado, sem test | rejeitado + test |
| `/* SELECT */ DELETE FROM t` (regex) | rejeitado, sem test | rejeitado + test |
| Tabela vazia preserva `columns` | sem test | testado |
| OID nao mapeado retorna `oid:N` | sem test | testado |

## Decisoes implementadas

- **`into` em FORBIDDEN_KEYWORDS:** safe — `INSERT INTO` ja era rejeitado por `insert`; `IN (subquery)` nao matcheia `\binto\b`. Nenhum SELECT valido contem palavra `INTO` (a sintaxe `SELECT INTO` cria tabela).
- **Warning corrigido:** o exemplo anterior (`WITH x AS (DELETE...)`) sugeria que o regex nao detectava CTE-embedded DML, mas o keyword scan captura `delete` corretamente. A nova mensagem evita afirmacoes falsas.
- **Tests AST para statements ja cobertos pelo walker:** documentacao executavel — se alguem alterar `ALLOWED_STMT_KEYS` por engano, esses tests pegam imediatamente.

## Itens nao aplicados (nice-to-have ja documentados)
Pequenos extras mencionados no QA report como "nice-to-have":
- Asserts unit dedicados para `bytea`/`xml`/`smallint`/`time` em `types-map.test.ts` (cobertura ja em 100%, redundante)
- SQL contendo apenas comentario (`/* ... */`) em regex (edge case raro, ja coberto indiretamente pelo stripping)
- `statement_timeout` com `pg_sleep` ja coberto em `tests/integration/db/pool.test.ts`

## Proximo passo recomendado
👉 **`/pwdev-code:verify F01`** para selar oficialmente o F01 inteiro (E01+E02+E03 ja com review + fixes aplicados), OU
👉 **`/pwdev-code:execute F02-E04`** para avancar para o framework de dry-run — todas as features de leitura estao agora hardened.
