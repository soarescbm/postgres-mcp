# Plan 02 — e2e-smoke ponta-a-ponta via spawn JSON-RPC

**Wave:** W1 (paralelo com P01/P03)
**Feature(s) cobertas:** Exit criteria do PHASE.md F04 ("Smoke test ponta-a-ponta passa em Postgres")
**Spec sections:** §2 entregavel 2; §3 setup + helper `mcpCall` + 10 cases; §5 e2e-smoke <30s; §6 stops 2/5; §7 prohibitions
**Decisoes aplicadas:** D83 (integration test, nao bash), D84 (1 spawn + multiplas mensagens via pipe)
**Dependencias:** estado atual F04-E08 (14 tools registradas + seed.sql existing + framework `withDryRun` hardened)

## Required Context
- `.planning/phases/F04-E09-release-readiness/spec.md` — §3 e2e-smoke setup + 10 test cases
- `.planning/phases/F04-E09-release-readiness/decisions.md` — D83, D84
- `scripts/seed.sql` (existing — popula `users`/`posts`/`comments`/`analytics`)
- `tests/integration/server.test.ts` (pattern de spawn server via `node dist/index.js`)
- `tests/helpers/postgres.ts` (`startPg`)

---

## T02-1 — `tests/integration/e2e-smoke.test.ts` ponta-a-ponta

**Files (1):** `tests/integration/e2e-smoke.test.ts` (new)

**Actions (7):**

1. **Setup (`beforeAll`):**
   - `startPg('16')` → handle pg
   - Build do server: `npm run build` (igual server.test.ts atual; ja existe pattern)
   - Aplicar `scripts/seed.sql` no container Postgres via `query()` ou `psql` via Testcontainer exec
   - Setar `process.env.DATABASE_URL = pg.url`

   **NOTA tecnica:** o seed.sql tem `DROP TABLE IF EXISTS` no inicio e `INSERT` no fim. Pode ser executado via:
   ```ts
   const seedSql = readFileSync('scripts/seed.sql', 'utf8');
   // pg-mem driver, ou via Testcontainer.exec, ou statement-by-statement
   await query(seedSql);  // pg driver aceita multi-statement em uma query
   ```
   Verificar que `query` em `src/db/query.ts` suporta multi-statement — `pg` driver aceita por default. Se nao funcionar, dividir em statements via split por `;\n`.

2. **Helper `mcpCall(child, method, params, id): Promise<JsonRpcResponse>`** — spawn ja feito; helper envia 1 mensagem via named pipe e aguarda resposta com `id` correspondente:
   ```ts
   async function mcpCall(
     stdin: WriteStream,
     stdoutChunks: string[],
     method: string,
     params: object | undefined,
     id: number,
   ): Promise<any> {
     const msg = JSON.stringify({ jsonrpc: '2.0', method, params, id });
     stdin.write(msg + '\n');
     await waitFor(
       () => stdoutChunks.join('').includes(`"id":${id}`),
       5000,
       `response for id ${id}`,
     );
     const lines = stdoutChunks.join('').split('\n').filter(l => l.trim());
     return lines.map(l => JSON.parse(l)).find(p => p.id === id);
   }
   ```

3. **Spawn server uma vez + named pipe (pattern D84 igual ao smoke manual visto antes):**
   ```ts
   import { spawn } from 'node:child_process';
   import { mkfifoSync } from 'node:fs';  // ou usar tmp file workaround
   // ... NAO usar mkfifo (Node nao tem builtin); usar spawn + stdin pipe
   const child = spawn('node', ['dist/index.js'], {
     env: { ...process.env, DATABASE_URL: pg.url, STATEMENT_TIMEOUT_MS: '5000' },
   });
   const stdoutChunks: string[] = [];
   const stderrChunks: string[] = [];
   child.stdout.on('data', (c: Buffer) => stdoutChunks.push(c.toString()));
   child.stderr.on('data', (c: Buffer) => stderrChunks.push(c.toString()));
   await waitFor(() => stderrChunks.join('').includes('"msg":"server started"'), 5000, 'server start');
   // Agora envia 10 mensagens via child.stdin
   ```

4. **10 chamadas em sequencia:**
   ```ts
   it('e2e smoke: 14 tools exercitadas via 10 chamadas JSON-RPC', async () => {
     // 1. tools/list — esperar 14 tools
     const r1 = await mcpCall(child.stdin, stdoutChunks, 'tools/list', undefined, 1);
     expect(r1.result.tools).toHaveLength(14);

     // 2. tools/call list_schemas — array com public + analytics
     const r2 = await mcpCall(child.stdin, stdoutChunks, 'tools/call', { name: 'list_schemas', arguments: {} }, 2);
     const schemas = JSON.parse(r2.result.content[0].text);
     expect(schemas.map((s: any) => s.name)).toEqual(expect.arrayContaining(['public', 'analytics']));

     // 3. describe_table users — schema do seed
     const r3 = await mcpCall(child.stdin, stdoutChunks, 'tools/call', { name: 'describe_table', arguments: { table: 'users' } }, 3);
     const usersSchema = JSON.parse(r3.result.content[0].text);
     expect(usersSchema.columns.map((c: any) => c.name)).toEqual(expect.arrayContaining(['id', 'email', 'name']));

     // 4. run_select count users — 5
     const r4 = await mcpCall(child.stdin, stdoutChunks, 'tools/call', { name: 'run_select', arguments: { sql: 'SELECT count(*)::int AS n FROM users' } }, 4);
     const countResult = JSON.parse(r4.result.content[0].text);
     expect(countResult.rows[0].n).toBe(5);

     // 5. insert_row preview — NAO muta
     const r5 = await mcpCall(child.stdin, stdoutChunks, 'tools/call', {
       name: 'insert_row',
       arguments: { table: 'users', values: { email: 'smoke@e.com', name: 'Smoke' }, confirm: false },
     }, 5);
     const preview = JSON.parse(r5.result.content[0].text);
     expect(preview.mode).toBe('preview');

     // 6. insert_row execute — COUNT muda
     const r6 = await mcpCall(child.stdin, stdoutChunks, 'tools/call', {
       name: 'insert_row',
       arguments: { table: 'users', values: { email: 'smoke@e.com', name: 'Smoke' }, confirm: true, returning: ['id', 'email'] },
     }, 6);
     const inserted = JSON.parse(r6.result.content[0].text);
     expect(inserted.mode).toBe('executed');
     expect(inserted.affectedRows).toBe(1);

     // 7. update_rows — affectedRows correto
     const r7 = await mcpCall(child.stdin, stdoutChunks, 'tools/call', {
       name: 'update_rows',
       arguments: { table: 'users', set: { role: 'admin' }, where: { email: 'smoke@e.com' }, confirm: true },
     }, 7);
     const updated = JSON.parse(r7.result.content[0].text);
     expect(updated.affectedRows).toBe(1);

     // 8. delete_rows — affectedRows correto
     const r8 = await mcpCall(child.stdin, stdoutChunks, 'tools/call', {
       name: 'delete_rows',
       arguments: { table: 'users', where: { email: 'smoke@e.com' }, confirm: true },
     }, 8);
     const deleted = JSON.parse(r8.result.content[0].text);
     expect(deleted.affectedRows).toBe(1);

     // 9. create_table — confirm:true, depois describe_table confirma
     const r9 = await mcpCall(child.stdin, stdoutChunks, 'tools/call', {
       name: 'create_table',
       arguments: {
         name: 'smoke_t',
         columns: [
           { name: 'id', type: 'serial', primary_key: true },
           { name: 'value', type: 'text' },
         ],
         confirm: true,
       },
     }, 9);
     const created = JSON.parse(r9.result.content[0].text);
     expect(created.mode).toBe('executed');

     // 10. drop_table — confirma; describe_table de smoke_t deve falhar
     const r10 = await mcpCall(child.stdin, stdoutChunks, 'tools/call', {
       name: 'drop_table',
       arguments: { table: 'smoke_t', confirm: true },
     }, 10);
     const dropped = JSON.parse(r10.result.content[0].text);
     expect(dropped.mode).toBe('executed');
   }, 30000);
   ```

5. **Teardown:**
   ```ts
   afterAll(async () => {
     if (child) {
       child.kill('SIGINT');
       await new Promise<void>((resolve) => child.on('exit', () => resolve()));
     }
     if (pg) await pg.stop();
   });
   ```

6. **Validacao adicional (opcional):**
   - Verificar `stderr` tem logs estruturados com `requestId` (de F04-E08)
   - Verificar que `tools/list` retorna nomes em ordem alfabetica
   - Stdout 100% JSON-RPC (sem leak)

7. **Verificacao:**
   ```bash
   PG_VERSION=16 npx vitest run tests/integration/e2e-smoke.test.ts --no-file-parallelism
   ```
   Esperado: 1 test grande (ou 10 tests separados se preferir granularidade — o plan estipula "10 chamadas em sequencia", pode ser 1 unico `it()` longo). Tempo < 30s.

**Decisao sobre granularidade:**
- **Opcao A:** 1 `it()` com 10 chamadas — facil de manter sequencia + estado compartilhado entre chamadas (smoke_t criada em #9 e removida em #10)
- **Opcao B:** 10 `it()` separados — mais visibilidade mas estado partilhado fica fragil
- **Escolha:** Opcao A — fidelidade ao cliente real (server reutilizado, estado acumula)

**Acceptance:**
- [ ] `npm run typecheck && lint` zero
- [ ] 1 test e2e-smoke verde em <30s
- [ ] 14 tools confirmadas em ordem alfabetica via tools/list
- [ ] mutacao preview NAO altera; execute altera
- [ ] CREATE + DROP table funciona ponta-a-ponta
- [ ] Total integration: ~163 tests (era 159 + 3 cleanup do P01 + 1 e2e-smoke = 163)

---

## Stop conditions herdadas (spec §6)
- **Stop #2** (e2e-smoke flaky): timeout em spawn ou pipe. Mitigacao: timeouts conservadores (5s por waitFor; 30s test total)
- **Stop #5** (e2e-smoke > 30s): spawn unico + pipe ja minimiza overhead (vs 10 spawns)

## Notas
- `seed.sql` aplicado uma vez em `beforeAll` — multi-statement support do pg driver e padrao
- Spawn server **uma vez** por suite, nao por test — pattern D84
- `mcpCall` helper centralizado evita duplicacao
- Estado compartilhado entre chamadas (insert/update/delete da mesma `smoke@e.com`) e DESEJADO — replica cliente real
