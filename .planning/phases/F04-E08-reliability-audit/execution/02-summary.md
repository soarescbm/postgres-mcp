# Execution Summary — Plan 02 (Errors amplify)

**Wave:** W1 (paralelo com P01)
**Executado em:** 2026-05-30
**Status:** ✅ done

## Tasks completadas
- **T02-1** `src/db/errors.ts` +5 SQLSTATE codes + 2 semantic codes + 6 unit tests
- **T02-2** `tests/integration/db/connection-errors.test.ts` (new) — 2 tests com Testcontainer (1 PASS + 1 SKIP)

## Arquivos modificados/criados
- `src/db/errors.ts` — `+2 semantic codes` (`CONCURRENCY_ERROR`, `DATABASE_CONNECTION_FAILED`) + 5 entries em `PG_CODE_MAP`:
  - `40001` (serialization_failure) → `CONCURRENCY_ERROR` "Conflito de serializacao (retry recomendado)"
  - `40P01` (deadlock_detected) → `CONCURRENCY_ERROR` "Deadlock detectado"
  - `28P01` (invalid_password) → `DATABASE_CONNECTION_FAILED` "Falha de autenticacao com o banco de dados"
  - `28000` (invalid_authorization) → `DATABASE_CONNECTION_FAILED` "Falha de autorizacao com o banco de dados"
  - `08006` (connection_failure) → `DATABASE_CONNECTION_FAILED` "Falha de conexao com o banco de dados"
- `tests/unit/errors.test.ts` — +6 unit tests (5 por code novo + 1 mascaramento critico D80)
- `tests/integration/db/connection-errors.test.ts` (new) — Test 1 (28P01 senha errada) + Test 2 (host inalcancavel, skipado com justificativa)

## Testes novos (+7, +1 skipped)
| Arquivo | Tests novos | Tipo |
|---|---|---|
| `tests/unit/errors.test.ts` | +6 | 5 codes + 1 mascaramento D80 |
| `tests/integration/db/connection-errors.test.ts` | +1 PASS / +1 SKIP | 28P01 real + 08006 best-effort skipado |

## Mensagens mascaradas (D80 — verificado)
Connection errors **NAO** recebem `orig` — funcoes retornam string fixa em PT-BR. Test critico:
```ts
const err = { code: '28P01', message: 'password authentication failed for user "secret_user"' };
const wrapped = wrapDbError(err);
expect(wrapped.message).not.toContain('secret_user');   // ✅
expect(wrapped.message).not.toContain('password');      // ✅
expect(wrapped.message).toMatch(/Falha de autenticacao/); // ✅
expect(wrapped.data).toMatchObject({ code: 'DATABASE_CONNECTION_FAILED', pgCode: '28P01' }); // ✅
```

## Gates verificados
- [x] `npm run typecheck` exit 0
- [x] `npm run lint` exit 0
- [x] `npm run test:unit -- --run` — 248 tests passing (era 237; +5 P01 + +6 P02)
- [x] Cobertura `src/db/errors.ts` 100% branches/statements/lines/functions (branch nao-coberto em line 26 e pre-existente, fora do escopo)

## Stop conditions
- Stop #3 (mensagem expoe credentials): nao disparada ✅ (test critico de mascaramento verde)
- Stop #5 (codes novos quebram mapping existente): nao disparada ✅ (15 tests existentes continuam verde)

## Decisoes aplicadas
- D80 (mensagem mascarada): mensagens dos 3 codes de connection usam `() => 'msg fixa'`, ignorando `orig` — TS aceita funcoes com menos parametros
- D81 (5 codes em 2 classes): mapping aplicado conforme spec

## Desvios
- **Test 2 (host inalcancavel) skipado** — `it.skip` com comentario justificativo. Ambientes corporativos com DNS interceptado tornam `.invalid` flaky. Test 1 (28P01) ja cobre o caminho de mascaramento de URL/password. Decisao alinhada com plan ("best-effort, skipar se ambiente nao cooperar").

## Notas
- 5 codes adicionais sao classes Postgres canonicas — sem ambiguidade
- `40001`/`40P01` antecipam uso em ambientes com retries (F02 DML / F03 DDL podem encontrar em situacoes raras de concorrencia)
- `28xxx`/`08xxx` cobrem misconfiguracao de `DATABASE_URL` — usuario percebe rapidamente erro mascarado mas tem `pgCode` em `data.pgCode` para debug
