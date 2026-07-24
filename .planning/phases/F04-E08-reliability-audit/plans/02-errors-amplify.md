# Plan 02 — Errors amplify: 5 SQLSTATE codes + 2 semantic codes + connection errors integration

**Wave:** W1 (paralelo com P01)
**Feature(s) cobertas:** FT24 (Error mapping amplify)
**Spec sections:** §2 entregavel 3; §3 PG_CODE_MAP extension; §5 +5 unit + 1-2 integration; §6 stops 3/5; §7 prohibitions
**Decisoes aplicadas:** D80 (mensagem mascarada para connection errors), D81 (5 codes em 2 classes)
**Dependencias:** F01-E01 `src/db/errors.ts` ja tem 10 codes mapeados (incluindo `2BP01` de F03-E06)

## Required Context
- `.planning/phases/F04-E08-reliability-audit/spec.md` — §3 PG_CODE_MAP entries, §5 ACs
- `.planning/phases/F04-E08-reliability-audit/decisions.md` — D80, D81
- `src/db/errors.ts` (estado atual: 10 codes em `PG_CODE_MAP`)
- `tests/unit/errors.test.ts` (15 tests existentes — pattern de mock pg errors)
- `tests/helpers/postgres.ts` (`startPg` para integration test de connection errors)

---

## T02-1 — `errors.ts` +5 codes + 2 semantic codes + unit tests

**Files (2):** `src/db/errors.ts` (modify), `tests/unit/errors.test.ts` (modify)

**Actions (5):**

1. **Auditoria do estado atual:**
   ```bash
   grep -n "'[0-9A-Za-z]\{5\}'" src/db/errors.ts
   ```
   Confirmar 10 codes ja presentes: `42P01`, `42703`, `42601`, `23505`, `23503`, `23502`, `23514`, `57014`, `53300`, `2BP01`. Lista de adicao: `40001`, `40P01`, `28P01`, `28000`, `08006`.

2. **Adicionar 2 semantic codes ao `SemanticDbCode` type:**
   ```ts
   export type SemanticDbCode =
     | 'TABLE_NOT_FOUND'
     | 'COLUMN_NOT_FOUND'
     | 'INVALID_QUERY'
     | 'CONSTRAINT_VIOLATION'
     | 'QUERY_TIMEOUT'
     | 'POOL_EXHAUSTED'
     | 'CONCURRENCY_ERROR'           // NOVO
     | 'DATABASE_CONNECTION_FAILED'  // NOVO
     | 'DATABASE_ERROR';
   ```

3. **Adicionar 5 entries ao `PG_CODE_MAP`:**
   ```ts
   const PG_CODE_MAP: Record<string, Mapping> = {
     // ... 10 existentes ...

     // Concurrency (Class 40)
     '40001': { code: 'CONCURRENCY_ERROR', message: () => 'Conflito de serializacao (retry recomendado)' },
     '40P01': { code: 'CONCURRENCY_ERROR', message: () => 'Deadlock detectado' },

     // Connection / authentication (Class 08, 28) — mensagens MASCARADAS
     '28P01': { code: 'DATABASE_CONNECTION_FAILED', message: () => 'Falha de autenticacao com o banco de dados' },
     '28000': { code: 'DATABASE_CONNECTION_FAILED', message: () => 'Falha de autorizacao com o banco de dados' },
     '08006': { code: 'DATABASE_CONNECTION_FAILED', message: () => 'Falha de conexao com o banco de dados' },
   };
   ```
   **Atencao D80:** mensagens nao recebem `orig` (sem `(orig) => ...`) — explicitamente ignoram detalhes de `err.message` que poderiam vazar password/user/host.

4. **Unit tests em `tests/unit/errors.test.ts` (+5 minimo, 1 por code):**
   Pattern existing tests:
   ```ts
   it('maps 40001 (serialization_failure) to CONCURRENCY_ERROR', () => {
     const err = { code: '40001', message: 'could not serialize access' };
     const wrapped = wrapDbError(err);
     expect(wrapped).toBeInstanceOf(McpError);
     expect(wrapped.data).toMatchObject({ code: 'CONCURRENCY_ERROR', pgCode: '40001' });
     expect(wrapped.message).toMatch(/Conflito de serializacao/);
   });
   ```
   Replicar para `40P01`, `28P01`, `28000`, `08006`.

   **Test critico de mascaramento (D80):**
   ```ts
   it('connection errors mask credentials in message (D80)', () => {
     const err = { code: '28P01', message: 'password authentication failed for user "secret_user"' };
     const wrapped = wrapDbError(err);
     // Mensagem mascarada NAO contem o nome do usuario nem detalhes
     expect(wrapped.message).not.toContain('secret_user');
     expect(wrapped.message).not.toContain('password');
     expect(wrapped.message).toMatch(/Falha de autenticacao/);
     // pgCode preservado para debug
     expect(wrapped.data).toMatchObject({ code: 'DATABASE_CONNECTION_FAILED', pgCode: '28P01' });
   });
   ```

5. **Verificacao:**
   ```bash
   npm run typecheck && npm run lint && npm run test:unit -- --run
   ```
   Esperado: 237 → ~243 unit tests (5 novos + 1 mascaramento = 6).

**Acceptance:**
- [ ] `npm run typecheck && lint` zero
- [ ] +6 unit tests verde
- [ ] 15 tests existentes continuam passando (regressao zero em codes ja mapeados, especialmente `42P01`, `57014`, `2BP01`)
- [ ] Cobertura `src/db/errors.ts` mantida em 100%
- [ ] Mensagens de connection errors mascaradas (sem leak de credentials no test)

---

## T02-2 — Connection errors integration test (best-effort)

**Files (1):** `tests/integration/db/connection-errors.test.ts` (new)

**Actions (4):**

1. **Setup com Testcontainer + senha errada:**
   ```ts
   import { describe, it, expect, beforeAll, afterAll } from 'vitest';
   import { startPg, type PgHandle } from '../../helpers/postgres.js';
   import { McpError } from '@modelcontextprotocol/sdk/types.js';
   import { closePool } from '../../../src/db/pool.js';
   import { query } from '../../../src/db/query.js';

   let pg: PgHandle;

   beforeAll(async () => {
     pg = await startPg('16');
   });

   afterAll(async () => {
     await closePool();
     if (pg) await pg.stop();
   });
   ```

2. **Test 1: senha errada → 28P01:**
   ```ts
   it('connection with wrong password rejects with 28P01 mapped to DATABASE_CONNECTION_FAILED', async () => {
     // Construir URL com senha errada baseado em pg.url
     // pg.url format: postgresql://test:test@127.0.0.1:PORT/test
     const badUrl = pg.url.replace(/:[^:@]+@/, ':WRONG_PASSWORD@');
     process.env.DATABASE_URL = badUrl;
     await closePool(); // forca recriar com nova URL

     let caught: unknown;
     try {
       await query('SELECT 1');
     } catch (e) {
       caught = e;
     }
     expect(caught).toBeInstanceOf(McpError);
     const err = caught as McpError;
     expect(err.data).toMatchObject({ code: 'DATABASE_CONNECTION_FAILED', pgCode: '28P01' });
     // Mascaramento verificado
     expect(err.message).not.toContain('WRONG_PASSWORD');
     expect(err.message).not.toContain('password');
   }, 15000);
   ```

3. **Test 2: connection failure (host inalcancavel) → 08006 (best-effort, pode skipar):**
   ```ts
   it('connection to unreachable host rejects with connection_failure (best-effort)', async () => {
     // Host garantido inalcancavel: TLD `.invalid` (RFC 6761)
     process.env.DATABASE_URL = 'postgresql://x:y@nonexistent.invalid:5432/db';
     process.env.STATEMENT_TIMEOUT_MS = '2000';
     await closePool();

     let caught: unknown;
     try {
       await query('SELECT 1');
     } catch (e) {
       caught = e;
     }
     expect(caught).toBeInstanceOf(McpError);
     const err = caught as McpError;
     // Aceitar qualquer codigo de DATABASE_CONNECTION_FAILED ou DATABASE_ERROR (fallback)
     // pgCode pode ser '08006' (connection_failure) ou ENOTFOUND/ECONNREFUSED do node
     expect(['DATABASE_CONNECTION_FAILED', 'DATABASE_ERROR']).toContain((err.data as { code: string }).code);
     // Mensagem mascarada (nao expoe URL)
     expect(err.message).not.toContain('nonexistent.invalid');
   }, 30000);
   ```
   **Decisao if flaky:** se o test 2 for instavel (timeout, DNS cache, etc.), marcar como `it.skip` com comentario explicito e mover para nice-to-have.

4. **Restaurar env apos cada test (cleanup):**
   ```ts
   afterEach(async () => {
     process.env.DATABASE_URL = pg.url;
     process.env.STATEMENT_TIMEOUT_MS = '5000';
     await closePool();  // forca pool fresh para proximo test
   });
   ```

**Acceptance:**
- [ ] `npm run typecheck && lint` zero
- [ ] Test 1 (28P01) verde — passa com Testcontainer
- [ ] Test 2 (08006) verde OU skipado com comentario justificativo
- [ ] Mensagens mascaradas (grep nao acha 'WRONG_PASSWORD' nem URL completa em stderr)
- [ ] Tempo da suite < 30s

---

## Stop conditions herdadas (spec §6)
- **Stop #3** (mensagem expoe credentials): test critico de T02-1 verifica `not.toContain('password')` ✅
- **Stop #5** (codes novos quebram mapping existente): 15 tests existentes devem continuar verde ✅

## Notas
- 5 codes adicionados sao **classes Postgres canonicas** — sem ambiguidade no SQLSTATE
- `40001`/`40P01` (concurrency) sao raros em dev/local mas comuns em ambientes com retries — mapping antecipa F02-E05/F03 uso intensivo
- `28P01`/`28000`/`08006` cobrem cenarios de misconfiguracao de `DATABASE_URL` — usuario percebe rapidamente
- Test de unreachable host pode ser flaky em ambientes corporativos com DNS interceptado — documentar
