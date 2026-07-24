# FT03 — Pool de conexoes Postgres + lifecycle

**Phase:** F01 | **Epic:** E01 | **Status:** pending | **Estimate:** S (4h)

## Objetivo
Criar `pg.Pool` configurado, expor um helper de query parametrizada, integrar lifecycle.

## Criterios de Aceite
- [ ] `src/db/pool.ts` exporta `getPool()` (lazy init) e `closePool()`
- [ ] `DATABASE_URL` lida de `process.env`; ausente -> erro claro no boot
- [ ] `POOL_MAX` (default 5) e `STATEMENT_TIMEOUT_MS` (default 10000) lidos do env
- [ ] Pool aplica `statement_timeout` via `connectionString` (`?options=-c statement_timeout=10000`) ou via `SET statement_timeout` por sessao
- [ ] `closePool()` chamado em SIGINT/SIGTERM (integrado em FT02)
- [ ] `src/db/query.ts` expoe `query<T>(sql, params)` retornando `{ rows, rowCount }`; nunca aceita concat de strings
- [ ] Teste unit: `DATABASE_URL` ausente -> erro
- [ ] Teste integration: conecta em Postgres, executa `SELECT 1`

## Arquivos a criar
- `src/db/pool.ts`
- `src/db/query.ts`
- `tests/unit/db/pool.test.ts`
- `tests/integration/db/pool.test.ts`

## Dependencias
- FT01, FT02

## Notas tecnicas
- Nunca logar `DATABASE_URL` completa (apenas host + db)

## Rastreabilidade
- PRD: MUST conexao + pool; NFR confiabilidade
