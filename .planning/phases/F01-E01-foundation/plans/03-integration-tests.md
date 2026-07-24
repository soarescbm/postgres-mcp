# Plan 03 — Testcontainers Helper + DB Integration Tests

**Wave:** W3 (paralelo com P04; depende de P02)
**Feature(s) cobertas:** FT03 (integration tests: connect, `statement_timeout`, `closePool` libera conexoes) + parte de FT21 trazida ao F01 no discovery
**Spec sections:** §5 (integration tests checklist); §6 (stops: timeout, pool nao encerra); §8 (DoD: `PG_VERSION=16 npm run test:integration`)
**Decisoes aplicadas:** D11 (`tests/{unit,integration,helpers}`), D12 (container por suite)
**Dependencias:** P02 (`getPool`, `query`, `closePool`, `loadEnv`); Docker disponivel no ambiente
**Saidas reutilizadas:** `tests/helpers/postgres.ts::startPg` sera consumido por E02 (schema tools) e E03 (read query) no futuro

## Required Context
- `.planning/phases/F01-E01-foundation/spec.md` — §5, §6
- `.planning/phases/F01-E01-foundation/decisions.md` — D11, D12
- `.planning/context/stack.md` — exemplo de `@testcontainers/postgresql`
- `.planning/context/pitfalls.md` — items 3 (`statement_timeout` limites), 10 (`search_path`), 11 (SSL local)

---

## T03-1 — `startPg` Testcontainers helper

**Files (1):** `tests/helpers/postgres.ts`

**Actions (3):**
1. Export `startPg(version: '13'|'14'|'15'|'16' = '16'): Promise<{ url: string, stop: () => Promise<void> }>` usando `PostgreSqlContainer` do `@testcontainers/postgresql` com `withDatabase('postgres_mcp_test')`, `withUsername('test')`, `withPassword('test')` (defaults aceitos), imagem `postgres:${version}-alpine`
2. Esperar `start()`; pegar URL via `container.getConnectionUri()`. Retornar `{ url, stop: () => container.stop({ timeout: 10000 }) }`
3. Helper auxiliar `withFreshPg(version, fn)` opcional (nao obrigatorio em P03; pode ficar para se aparecer redundancia em E02)

**Acceptance:**
- [ ] Helper importavel em testes integration
- [ ] `startPg('16')` < 15s com imagem em cache; primeira execucao (pull) pode exceder
- [ ] `stop()` derruba container deterministicamente (sem leak)

---

## T03-2 — Pool integration tests

**Files (1):** `tests/integration/db/pool.test.ts`

**Actions (5):**
1. `beforeAll`: `const pg = await startPg('16')`; `process.env.DATABASE_URL = pg.url`; `process.env.STATEMENT_TIMEOUT_MS = '2000'` (mais curto para teste pratico)
2. `afterAll`: `await closePool(); await pg.stop()`
3. Test #1: `await query<{x: number}>('SELECT 1::int AS x')` retorna `{ rows: [{ x: 1 }], rowCount: 1 }`
4. Test #2 (STOP condition spec §6 #2): `await expect(query("SELECT pg_sleep(5)")).rejects.toThrow()` em <3s; erro tem `data.pgCode === '57014'`. **Se nao rejeitar, parar e investigar `pool.on('connect')` — `statement_timeout` nao foi aplicado**
5. Test #3: `closePool()` libera conexoes -> abrir um pool ad-hoc com a mesma URL e checar `SELECT count(*) FROM pg_stat_activity WHERE datname = $1` antes/depois (delta >=1 idle conn fechada). Tolerar pequenas variacoes (>=1 e suficiente como sinal)

**Acceptance:**
- [ ] `PG_VERSION=16 npm run test:integration -- tests/integration/db/pool.test.ts` verde
- [ ] Tempo total da suite <30s

---

## T03-3 — Query integration test

**Files (1):** `tests/integration/db/query.test.ts`

**Actions (4):**
1. Mesmo `beforeAll`/`afterAll` que T03-2 (extrair para helper compartilhado em `tests/helpers/postgres.ts` apenas se houver duplicacao real entre suites — manter inline em P03 se simples)
2. Test #1: query parametrizada `await query<{n: number}>('SELECT $1::int AS n', [42])` retorna `{ n: 42 }`
3. Test #2: tabela inexistente -> `await query('SELECT * FROM no_such_table')` rejeita; erro e `McpError`, `error.data.code === 'TABLE_NOT_FOUND'`, mensagem nao contem stack interno
4. Test #3: int8 round-trip. Criar tabela temp `CREATE TEMP TABLE t (n BIGINT)`; `INSERT INTO t VALUES ($1)` com `9007199254740993` (1 acima de `MAX_SAFE_INTEGER`); `SELECT n FROM t` retorna numero (com perda precisao documentada); verificar via `vi.spyOn(log, 'warn')` que warning foi emitido

**Acceptance:**
- [ ] `vitest run tests/integration/db/query.test.ts` verde
- [ ] Cobertura combinada `src/db/` agora >=50%

---

## Stop conditions herdadas (spec §6)
- Se T03-2 #2 nao falhar com `57014`, suspender e validar manualmente que `SET statement_timeout` esta acontecendo (rodar `SHOW statement_timeout` numa conexao do pool)
- Se Docker nao estiver disponivel no ambiente, marcar suite como `it.skipIf(...)` e abrir TODO claro em `state.md`
