# Plan 01 — SQL Validator (AST + regex fallback)

**Wave:** W1 (sequencial)
**Feature coberta:** FT09 (SQL validator com gate de SELECT/EXPLAIN)
**Spec sections:** §3 entidade `isReadOnlyQuery`; §3 regras (AST blacklist, multi-statement, fallback regex); §5 unit tests (>=30 casos); §6 stops 1, 2, 6
**Decisoes aplicadas:** D29 (libpg-query primario + fallback), D30 (libpg-query@^17), D31 (blacklist por sufixo Stmt), D32 (multi-statement detection), D33 (SET/RESET rejeitados)
**Dependencias:** F01-E01 + F01-E02 completos
**Saidas que P02 consome:** `isReadOnlyQuery` exportada de `src/db/sql-validator.ts`

## Required Context
- `.planning/phases/F01-E03-read-query/spec.md` — §3, §5, §6
- `.planning/phases/F01-E03-read-query/decisions.md` — D29-D33
- `.planning/context/pitfalls.md` — items relacionados a SQL injection / comentarios
- `src/log.ts` (usado para warning de fallback)

---

## T01-1 — Install libpg-query + AST validator

**Files (2):** `package.json` (modify), `src/db/sql-validator.ts` (new)

**Actions (5):**
1. `npm install libpg-query@^17` — verificar exit 0; checar `node_modules/libpg-query/build/Release/*.node` existe (binding nativo); se falhar (ex.: no pre-built binary for darwin-arm64 + sem toolchain de build), parar e seguir para T01-2 que ativa fallback. Registrar versao em `package.json` deps
2. `src/db/sql-validator.ts`: estrutura modulo com `let astAvailable: boolean = false`; ao top-level fazer `try { const pgQuery = await import('libpg-query'); astAvailable = true } catch (err) { log.warn('libpg-query not available, falling back to regex validator', { err }); }`. Como ESM nao tem top-level conditional import sincrono, usar `let pgQueryModule: typeof import('libpg-query') | null = null` populado em initialization helper
3. AST walker: `function containsForbiddenStmt(node: unknown): string | null` — recursivamente walk JSON; se node e objeto com chave que termina em `Stmt` e nao e `SelectStmt`/`ExplainStmt`, retorna o nome do stmt; senao continua em propriedades/arrays
4. `validateViaAst(sql: string): { ok: true } | { ok: false, reason: string }` — chama `pgQueryModule.parse(sql)`; se `parse_tree.length !== 1`, reject; se walker retorna stmt proibido, reject; em parse error catch -> reject com message
5. Export tentativo de `isReadOnlyQuery` (sera ampliado em T01-2 para incluir fallback). Initial export so AST quando disponivel; senao throw "validator not initialized"

**Acceptance:**
- [ ] `npm install libpg-query@^17` exit 0 OU pula com warning para T01-2
- [ ] `src/db/sql-validator.ts` exporta `isReadOnlyQuery` + helpers internos
- [ ] AST walker rejeita todos os Stmt nao-allowlist
- [ ] `npm run typecheck && npm run lint` zero

---

## T01-2 — Regex fallback

**Files (1):** `src/db/sql-validator.ts` (extend)

**Actions (3):**
1. `validateViaRegex(sql: string): { ok: true } | { ok: false, reason: string }`. Pipeline: (a) `stripComments(sql)` (`/--.*$/gm` + `/\/\*[\s\S]*?\*\//g`); (b) `stripStrings(sql)` (regex `/'([^']|'')*'/g` -> placeholder); (c) lowercase + trim; (d) primeiro token significativo deve estar em `['select', 'explain', 'with']`; (e) sem `;` significativos restantes (apenas no fim opcional); (f) sem palavras proibidas `\b(insert|update|delete|drop|create|alter|truncate|copy|grant|revoke|merge|set|reset)\b`
2. `isReadOnlyQuery` unificado: se `pgQueryModule !== null`, chama `validateViaAst`; senao chama `validateViaRegex`. No primeiro chamada, log info ou warn dependendo de qual modo esta ativo (only-once flag para nao spam)
3. Aviso explicito em `pitfalls.md` ou comentario JSDoc: fallback regex NAO detecta CTE com mutacao embutida (`WITH x AS (DELETE...) SELECT * FROM x`). Documentar no description do tool em P02

**Acceptance:**
- [ ] Fallback regex implementado e testado isoladamente (mesmo se AST estiver disponivel)
- [ ] `isReadOnlyQuery` escolhe modo automaticamente
- [ ] Warning emitido **uma vez** em fallback (nao spam por chamada)

---

## T01-3 — Unit tests (30+ adversarial cases)

**Files (1):** `tests/unit/sql-validator.test.ts` (new)

**Actions (4):**
1. Block "AST mode" (ou modo ativo): 11 casos aceitos (spec §5 lista 1-11), incluindo CTE simples, EXPLAIN, EXPLAIN ANALYZE, subquery, JOIN, window function, aggregate, e o caso `SELECT 'DROP TABLE'` (string literal contendo palavra-chave)
2. 19 casos rejeitados (spec §5 lista 12-30): INSERT/UPDATE/DELETE/DROP/CREATE/ALTER/TRUNCATE/COPY/GRANT/REVOKE/MERGE/SET/RESET; CTE com DELETE (`WITH x AS (DELETE FROM users RETURNING *) SELECT * FROM x`); multi-statement; SQL vazio; SQL invalido
3. Block "fallback regex mode": forcar `validateViaRegex` diretamente (re-export ou usar `__test_validateViaRegex`); validar que regex aceita os 11 golden, rejeita 12-24 (DML/DDL/SET) + multi-statement. **Documentar** que regex falha em #25 (CTE com mutacao) — incluir um test esperando este behavior (regex DEVE aceitar CTE com DELETE, AST DEVE rejeitar)
4. Cobertura `src/db/sql-validator.ts` >=85%

**Acceptance:**
- [ ] >=30 tests passando (11 accepted + 19 rejected + variantes de fallback)
- [ ] Cobertura `src/db/sql-validator.ts` >=85%
- [ ] Linter zero

---

## Stop conditions herdadas (spec §6)
- Se `libpg-query` binding nao instala: ativar fallback automaticamente (NAO bloqueante; e parte do design)
- Se algum caso adversarial do spec falhar no AST: parar e auditar walker
- Se fallback regex permitir CTE com mutacao: documentar e prosseguir (limitacao conhecida)
