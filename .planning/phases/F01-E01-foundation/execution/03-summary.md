# Execution Summary — Plan 03 (Testcontainers + DB Integration Tests)

**Wave:** W3 (executado antes de P04)
**Executado em:** 2026-05-17
**Status:** ✅ done (apos correcao de stop-condition)

## Tasks completadas
- **T03-1** `tests/helpers/postgres.ts` — `startPg(version)` usando `@testcontainers/postgresql` 11.x
- **T03-2** `tests/integration/db/pool.test.ts` (3 tests: connect+SELECT 1, statement_timeout, closePool releases connections)
- **T03-3** `tests/integration/db/query.test.ts` (3 tests: parametrizada, TABLE_NOT_FOUND wrapping, int8 round-trip + warning)

## Gates verificados
- [x] `npm run test:integration` exit 0 — **6 testes passando**
- [x] Tempo total <30s (5.66s no segundo run com imagem em cache; primeiro run ~34s)
- [x] Test #2 (statement_timeout) rejeita em <3.5s — passa
- [x] Test #3 (closePool) reduz contagem de conexoes em `pg_stat_activity` — passa

## Stop condition disparada e corrigida
**Spec §6 #2 — statement_timeout nao aplica.** Primeira execucao falhou:
```
"failed to set statement_timeout", err: { code: "42601", message: "syntax error at or near \"$1\"" }
```

**Root cause:** Postgres `SET` nao aceita parameter binding (`$1`). O plan D06 original prescrevia `SET statement_timeout = $1::int` via `pool.on('connect')`, mas pg rejeita com 42601. Bonus: o pattern de `void client.query(...).catch(...)` em `pool.on('connect')` tambem disparava deprecation warning sobre chain-of-queries no pg 8.x.

**Correcao:** mudei para `PoolConfig.options = '-c statement_timeout=${env.statementTimeoutMs}'` — aplicado server-side no startup de cada conexao. Sem injection (valor validado em `env.ts` como inteiro positivo). D06 atualizado em `decisions.md`.

**Re-execucao:** 6/6 testes passando, sem warnings.

## Desvios do plan
1. **`test:integration` script ganhou `--no-file-parallelism`** — vitest 4 default paraleliza arquivos, e as integration tests compartilham `process.env.DATABASE_URL`. Sem este flag, pool.test e query.test correriam concorrentemente, gerando race. Sequencial em `--no-file-parallelism` mantem os dois arquivos isolados (cada um sobe seu container). Tempo total aceitavel.
2. **D06 reescrito** durante execucao (registrado em `decisions.md` com nota "Revisado em execucao 2026-05-17 (P03)"). Decisao original era reversivel — assim foi.

## Arquivos criados
- `tests/helpers/postgres.ts`
- `tests/integration/db/pool.test.ts`
- `tests/integration/db/query.test.ts`

## Arquivos modificados
- `src/db/pool.ts` — `pool.on('connect')` removido; adicionado `options: -c statement_timeout=${ms}` em `PoolConfig`
- `package.json` — `test:integration` ganhou `--no-file-parallelism`
- `.planning/phases/F01-E01-foundation/decisions.md` — D06 atualizado

## Cobertura combinada (unit + integration)
Nao re-executado nesta turn (P04 ira disparar `npm run test:coverage` ao final). Esperado: `src/db/pool.ts` + `query.ts` sairem de 0% para ~60-80% (cobertos por integration tests).
