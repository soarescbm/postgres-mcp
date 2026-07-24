# Plan 02 — Env, Logger, DB Helpers + Unit Tests

**Wave:** W2 (sequencial; depende de P01)
**Feature(s) cobertas:** FT03 (env, pool, query) + stubs de FT23 (logger) e FT24 (error mapping)
**Spec sections:** §3 (entidades `env`/`log`/`Pool`/`query`/`wrapDbError`); §5 (unit tests + cobertura >=50%); §6 (stops: timeout, DATABASE_URL leak); §7 (no concat SQL, no default export)
**Decisoes aplicadas:** D05 (lazy pool singleton), D06 (`statement_timeout` via `on('connect')`), D09 (log stub), D10 (`wrapDbError` stub), D13 (env module), D16 (`noUncheckedIndexedAccess`)
**Dependencias:** P01 completo (TS/eslint/vitest funcionando)
**Saidas que P03 + P04 consomem:** `getPool`, `closePool`, `query<T>`, `wrapDbError`, `log`, `loadEnv`

## Required Context
- `.planning/phases/F01-E01-foundation/spec.md` — §3, §5, §6, §7
- `.planning/phases/F01-E01-foundation/decisions.md` — D05, D06, D09, D10, D13, D16
- `.planning/context/stack.md` — `pg.Pool` config; `pool.on('connect', ...)` setando `statement_timeout`
- `.planning/context/pitfalls.md` — items 1 (stdout pollution), 2 (pool nao encerra), 4 (BigInt/int8), 12 (DATABASE_URL leak)

---

## T02-1 — env parser + unit tests

**Files (2):** `src/env.ts`, `tests/unit/env.test.ts`

**Actions (4):**
1. `loadEnv(env: NodeJS.ProcessEnv = process.env): EnvConfig` retorna `{ databaseUrl, poolMax, statementTimeoutMs, logLevel }`. Aceitar `env` injetado para facilitar tests
2. `databaseUrl`: le `env.DATABASE_URL`; vazio/ausente -> `throw new Error('DATABASE_URL is required')`. Caller (em `src/index.ts`) faz log + exit
3. Defaults numericos: `POOL_MAX=5`, `STATEMENT_TIMEOUT_MS=10000`. Parse com `Number()`; validar `Number.isInteger` + `> 0`; senao throw com nome da var. `logLevel`: aceitar so `info|warn|error`; default `info`
4. Unit tests: (a) DATABASE_URL ausente -> throw com mensagem clara; (b) defaults aplicados quando vars opcionais ausentes; (c) `POOL_MAX=abc` -> throw; (d) `STATEMENT_TIMEOUT_MS=0` -> throw; (e) `LOG_LEVEL=debug` -> throw (valor nao permitido em F01); (f) DATABASE_URL real (qualquer URL valida) e aceita sem normalizar

**Acceptance:**
- [ ] `vitest run tests/unit/env.test.ts` verde
- [ ] Cobertura `src/env.ts` >=95%
- [ ] Sem default export

---

## T02-2 — log stub + unit tests

**Files (2):** `src/log.ts`, `tests/unit/log.test.ts`

**Actions (4):**
1. `log = { info, warn, error }`, cada um com assinatura `(msg: string, fields?: Record<string, unknown>) => void`. Escreve uma linha JSON em **stderr** (`process.stderr.write(JSON.stringify({...}) + '\n')`): `{ timestamp, level, msg, ...fields }`
2. **Sanitizacao basica de DATABASE_URL:** antes de stringify, percorrer `fields` recursivamente; se valor for `string` que case `/postgres(ql)?:\/\/[^\s'"]+/i`, substituir por `[REDACTED]`. Tambem aplicar a `msg`
3. Serializacao especial: se `fields.err instanceof Error`, expandir para `{ name, message, code?: (err as any).code }` (sem stack)
4. Unit tests: (a) escreve so em stderr, nunca em stdout (capturar via `vi.spyOn(process.stdout, 'write')`); (b) JSON valido por linha (`JSON.parse(line)` ok); (c) `DATABASE_URL=postgresql://u:p@h/d` em fields aparece como `[REDACTED]`; (d) `err: new Error('boom')` vira `{ name: 'Error', message: 'boom' }`; (e) ordering: `timestamp` -> `level` -> `msg` -> resto

**Acceptance:**
- [ ] `vitest run tests/unit/log.test.ts` verde
- [ ] Cobertura `src/log.ts` >=85%
- [ ] Stdout nunca recebe escrita do logger nos tests
- [ ] Substring `'postgresql://'` nao aparece no output bruto dos tests (grep)

---

## T02-3 — Pool + query + `wrapDbError` stub

**Files (3):** `src/db/pool.ts`, `src/db/query.ts`, `src/db/errors.ts`

**Actions (5):**
1. `src/db/pool.ts`: modulo-level `let pool: Pool | undefined`. `getPool(): Pool` cria com `new Pool({ connectionString: env.databaseUrl, max: env.poolMax })`; registra `pool.on('connect', async client => { await client.query('SET statement_timeout = $1::int', [env.statementTimeoutMs]) })` (D06); registra `pool.on('error', err => log.error('pool error', { err }))`; **setTypeParser(20, v => v === null ? null : Number(v))** para int8 com warning se `Math.abs(n) > Number.MAX_SAFE_INTEGER` (pitfalls item 4)
2. `closePool(): Promise<void>` chama `pool?.end()` e zera o modulo. Idempotente
3. `src/db/query.ts`: `query<T = Record<string, unknown>>(sql: string, params: ReadonlyArray<unknown> = []): Promise<{ rows: T[], rowCount: number }>`. Usa `getPool().query<T>(sql, [...params])`. Em catch: `throw wrapDbError(err)`. Sem aceitar template strings ou concat — `sql` so via string literal
4. `src/db/errors.ts`: stub `wrapDbError(err: unknown): McpError`. Reconhece subset: `42P01` -> `'TABLE_NOT_FOUND'`, `42601` -> `'INVALID_QUERY'`, `57014` -> `'QUERY_TIMEOUT'`, default -> `'DATABASE_ERROR'`. Construir `new McpError(ErrorCode.InternalError, message, { code: <semantic>, pgCode: err.code })`. Nunca incluir stack. **Mapping completo em FT24/F04**
5. Verificar com `npm run lint` + `npm run typecheck` que nada quebra; sem default exports

**Acceptance:**
- [ ] `npm run typecheck` exit 0
- [ ] `npm run lint` exit 0
- [ ] Cobertura `src/db/` em unit-tests >=30% (integration em P03 leva pra >=50%)
- [ ] `wrapDbError` lanca `McpError` sem stack; preserva `pgCode` em `data`

---

## Stop conditions herdadas (spec §6)
- Se `setTypeParser` quebrar testes ou tipos, reverter int8 -> Number e abrir TODO para `BigInt` em FT22 (matriz de tipos)
- Se algum metodo do logger emitir em stdout (test #a falha), parar imediatamente — risco de stdout pollution catastrofico em runtime stdio
