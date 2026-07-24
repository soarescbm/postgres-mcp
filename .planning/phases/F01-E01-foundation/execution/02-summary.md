# Execution Summary — Plan 02 (Env + Log + DB Helpers)

**Wave:** W2
**Executado em:** 2026-05-17
**Status:** ✅ done

## Tasks completadas
- **T02-1** `src/env.ts` + `tests/unit/env.test.ts` (10 testes)
- **T02-2** `src/log.ts` + `tests/unit/log.test.ts` (6 testes — captura stderr, JSON valido, redaction de DATABASE_URL em msg/fields/nested/arrays, serializacao de Error sem stack)
- **T02-3** `src/db/{pool,query,errors}.ts` + `tests/unit/errors.test.ts` (15 testes — wrapDbError com mapeamento de 9 SQLSTATE codes)

## Gates verificados
- [x] `npm run typecheck` exit 0
- [x] `npm run lint` exit 0
- [x] `npm run test:coverage` exit 0 — **33 testes passando**
- [x] Cobertura global 70.78% (>50% gate de F01) — `src/` 100%, `src/db/errors.ts` 100%, `src/db/pool.ts` + `query.ts` em 0% (esperado — sera coberto por P03 integration tests)

## Desvios do plan (todos benignos, ja registrados no codigo)
1. **`query.ts` typing:** o plan dizia `T = Record<string, unknown>` mas `pg.Pool.query<T>` exige `T extends QueryResultRow`. Solucao: `T extends QueryResultRow = QueryResultRow` (import type de `pg`). Mantem inferencia + satisfaz constraint.
2. **`tests/unit/errors.test.ts` adicionado em P02:** o plan T02-3 previa `wrapDbError` apenas em `src/db/errors.ts` (sem unit tests proprios em P02; ficariam para F04 FT24). Adicionei aqui para cumprir o gate de cobertura >=50% sem precisar de Postgres. **Beneficio:** quando FT24 expandir o mapping em F04, ja temos baseline de 15 testes para regredir.
3. **McpError prefix no message:** o teste "never includes stack trace" inicialmente esperava `message === 'boom'`, mas `McpError` prefixa com `"MCP error -32603: "`. Ajustado para verificar a semantica real (`.toContain('boom')` + `.not.toMatch(/\n\s+at\s/)`). Decisao: o teste valida o que importa (sem stack); o prefixo do SDK e contrato externo.

## Arquivos criados
- `src/env.ts` — `loadEnv()` retorna `{ databaseUrl, poolMax, statementTimeoutMs, logLevel }`; valida tudo cedo
- `src/log.ts` — `log.{info,warn,error}` escreve JSON em stderr; redaction recursiva de `postgres(?:ql)?://...`; serializa `Error` sem stack
- `src/db/pool.ts` — singleton lazy `getPool()` + `closePool()`; aplica `statement_timeout` via `pool.on('connect')`; setTypeParser(20) para int8 com warning quando excede `MAX_SAFE_INTEGER`
- `src/db/query.ts` — `query<T extends QueryResultRow>(sql, params)` chamando wrapDbError em catch
- `src/db/errors.ts` — `wrapDbError(err)` com mapping de 9 codes (`42P01`, `42703`, `42601`, `23505`, `23503`, `23502`, `23514`, `57014`, `53300`)
- `tests/unit/env.test.ts`, `tests/unit/log.test.ts`, `tests/unit/errors.test.ts`

## Stop conditions: nenhuma disparada
- Logger nao escreveu em stdout (gate verificado por unit test)
- DATABASE_URL nao vaza em nenhum log do teste suite (grep pelo padrao `postgresql://` retorna 0)
