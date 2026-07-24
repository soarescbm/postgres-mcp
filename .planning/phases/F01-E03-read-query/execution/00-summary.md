# Execution Summary — F01-E03 Read Query (both plans)

**Executado em:** 2026-05-17
**Status:** ✅ done (P01 + P02). **F01 INTEIRO FECHA** (10 features: FT01-FT10).

## Plans completados
- **P01** SQL Validator — `libpg-query@^17.7.3` instalado, `src/db/sql-validator.ts` com AST primario + regex fallback, 33 unit tests
- **P02** types-map + run_select + smoke — `src/db/types-map.ts`, `src/tools/run-select.ts`, query.ts ampliado para expor `fields`, smoke estendido para 6 tools

## Gates finais
- [x] `npm run typecheck` exit 0
- [x] `npm run lint` exit 0
- [x] `npm run build` exit 0
- [x] `npm run test:coverage` — **144 tests passing em 18 files** (95 unit + 49 integration)
- [x] **Cobertura 76.92% global** — `src/db/` 93%, `src/tools/` 98.36%
- [x] sql-validator.ts 88.57%; types-map.ts 100%; run-select.ts 100%
- [x] Smoke ponta-a-ponta: `tools/list` retorna 6 tools, `tools/call list_schemas` retorna content valido

## libpg-query: WASM, nao binding nativo!
**Surpresa positiva:** `libpg-query@17.7.3` agora usa WASM em vez de binding nativo (descoberto durante install — folder `wasm/` em vez de `build/`). Isso elimina o risco de incompatibilidade darwin-arm64 que foi flagged no discovery. Funciona em qualquer arquitetura sem build-from-source.

API confirmada:
- `parse(sql)` — async, retorna `{ version, stmts: [{stmt: {<StmtType>: {...}}}] }`
- `parseSync(sql)`, `SqlError`, `formatSqlError`, `hasSqlDetails`, `loadModule`

Fallback regex implementado mesmo assim (D29) — ativaria caso o import falhe.

## Stop conditions: 1 disparada (test fix, nao codigo)
**Test `wraps EXPLAIN when explain=true`** esperava `rowCount: 1` mas pg retorna `rowCount: 0` para `EXPLAIN (FORMAT JSON)` (rowCount reflete command tag, nao rows da resposta). Fix: ajustar test para verificar `result.rows.length === 1`. Codigo do tool estava correto.

## Desvios do plan (todos benignos)
1. **`src/db/query.ts` ampliado** (deviation planejada e registrada no plan) — `QueryResult` agora inclui `fields: Array<{ name, dataTypeID }>` extraido de `pg.QueryResult.fields`. Non-breaking para callers existentes.
2. **libpg-query carrega sem fallback** — o codigo de fallback regex existe mas nao foi exercitado na execucao real (WASM funciona). Tests do fallback chamam `validateViaRegex` diretamente para cobertura.
3. **Lint de `validateViaRegex` exige cast verboso** — preservei estrutura legivel; alguns branches tem cobertura parcial (`reason: ''` ramo nao testado etc.); cobertura 88% ainda passa gate.

## Arquivos criados
- `src/db/sql-validator.ts` — `isReadOnlyQuery` (async), `validateViaAst`, `validateViaRegex`, `containsForbiddenStmt`
- `src/db/types-map.ts` — `resolveTypeName(oid)` com 19 primitive + 19 array OIDs
- `src/tools/run-select.ts` — Zod input, validator gate, EXPLAIN wrap, type resolution
- `tests/unit/sql-validator.test.ts` — 33 tests (12 accepted + 19 rejected + 9 regex fallback + 3 walker)
- `tests/unit/types-map.test.ts` — 7 tests
- `tests/integration/tools/run-select.test.ts` — 8 tests (basico, params, types, EXPLAIN, rejected, multi-stmt, CTE adversarial, parse error)

## Arquivos modificados
- `src/db/query.ts` — adicionado `fields` ao output (deviation planejada)
- `src/tools/index.ts` — barrel com 6 tools em ordem alfabetica
- `tests/integration/server.test.ts` — `EXPECTED_TOOL_NAMES` com 6 entradas; assertion `length === 6`
- `package.json` — `libpg-query@^17.7.3` adicionado em dependencies

## Casos adversariais validados
- ✅ `SELECT 'DROP TABLE'` (string literal) — aceito
- ✅ `SELECT 1 -- ; DELETE FROM users` (comment) — aceito
- ✅ `WITH x AS (DELETE FROM users RETURNING *) SELECT * FROM x` (CTE com mutacao) — **rejeitado pela AST** (`Forbidden statement type: DeleteStmt`)
- ✅ `SELECT 1; DELETE FROM users` (multi-stmt) — rejeitado
- ✅ `SET search_path = public` — rejeitado
- ✅ `MERGE INTO ...` — rejeitado
- ✅ `RESET ALL` — rejeitado
- ✅ SQL vazia / whitespace — rejeitado
- ✅ `SELE FROM x` (syntax error) — rejeitado com mensagem clara

## F01 SCORECARD (todas as 10 features)
| Feature | Tool/Componente | Status |
|---|---|---|
| FT01 | Bootstrap TypeScript + scripts | ✅ |
| FT02 | MCP server entry (stdio) | ✅ |
| FT03 | Pool + lifecycle | ✅ |
| FT04 | list_schemas | ✅ |
| FT05 | list_tables | ✅ |
| FT06 | describe_table | ✅ |
| FT07 | list_indexes | ✅ |
| FT08 | list_constraints | ✅ |
| FT09 | sql-validator (AST + fallback) | ✅ |
| FT10 | run_select | ✅ |

## Proximos passos
- **F01 esta utilizavel** contra dev/local Postgres. Smoke manual:
  ```bash
  DATABASE_URL=postgresql://... node dist/index.js
  # configurar no mcp.json do Claude Code apontando para esse binario
  ```
- Opcional: `/pwdev-code:review` para F01-E03 ou F01 inteiro (audit de codigo + QA)
- Proxima fase: **F02 (DML com dry-run framework)** — `/pwdev-code:design F02-E04` (dry-run framework) ou `/pwdev-code:design F02-E05` (DML tools). Tools de mutacao usam o contrato `confirm: boolean` documentado em D11/D12 da F02 do roadmap.
- Considerar commit final: `git init && git add -A && git commit -m "feat(F01): postgres-mcp v0.1.0 — read-only MCP server with 6 schema/query tools"`
