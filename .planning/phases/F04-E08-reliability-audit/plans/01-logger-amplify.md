# Plan 01 — Logger amplify: `log.child()` + `requestId` UUID v4 por tool call

**Wave:** W1 (paralelo com P02)
**Feature(s) cobertas:** FT23 (Logger amplify)
**Spec sections:** §2 entregavel 1+2; §3 Logger.child + CallToolRequestSchema handler; §5 +4 unit tests; §6 stops 1/2/6; §7 prohibitions
**Decisoes aplicadas:** D78 (immutable child), D79 (parametro `context` opcional)
**Dependencias:** F01-E01 `src/log.ts` ja existe (JSON stderr + redaction); F03-E06 `src/server.ts` ja existe (CallToolRequestSchema handler com Zod catch)

## Required Context
- `.planning/phases/F04-E08-reliability-audit/spec.md` — §3 Logger interface; §5 ACs unit + integration
- `.planning/phases/F04-E08-reliability-audit/decisions.md` — D78, D79
- `src/log.ts` (estado atual: `info/warn/error` + redaction)
- `tests/unit/log.test.ts` (6 tests existentes — pattern de mock de `process.stderr.write`)
- `src/server.ts` (CallToolRequestSchema handler com Zod catch global de F02-E05)
- `tests/integration/server.test.ts` (3 smoke tests existentes via spawn)

---

## T01-1 — `log.child()` API + Logger type + unit tests

**Files (2):** `src/log.ts` (modify), `tests/unit/log.test.ts` (modify)

**Actions (5):**

1. **Tipar `Logger` interface em `src/log.ts`:**
   ```ts
   export type Logger = {
     info: (msg: string, fields?: Fields) => void;
     warn: (msg: string, fields?: Fields) => void;
     error: (msg: string, fields?: Fields) => void;
     child: (extra: Fields) => Logger;
   };
   ```
   Exportar tipo `Logger` para uso externo.

2. **Adicionar `child(extra)` ao logger raiz:**
   - Closure que carrega `extra` (Fields) e retorna novo `Logger`
   - Cada chamada de `info/warn/error` no child faz `emit(level, msg, { ...extra, ...fields })` — `fields` override extras
   - **Imutabilidade:** chamar `root.child({a:1})` 2x retorna 2 instancias independentes (sem mutacao em root nem entre elas)
   - **Encadeamento:** `root.child({a:1}).child({b:2})` aplica `extra` recursivo `{a:1, b:2}`
   - **Redaction** continua aplicado em todos os caminhos (root + child) via `redact()` ja existente no emit

3. **Implementacao (factory pattern):**
   ```ts
   function createLogger(extra: Fields = {}): Logger {
     const mergeAndEmit = (level: Level, msg: string, fields?: Fields) => {
       emit(level, msg, fields ? { ...extra, ...fields } : extra);
     };
     return {
       info: (msg, fields) => mergeAndEmit('info', msg, fields),
       warn: (msg, fields) => mergeAndEmit('warn', msg, fields),
       error: (msg, fields) => mergeAndEmit('error', msg, fields),
       child: (newExtra) => createLogger({ ...extra, ...newExtra }),
     };
   }
   export const log: Logger = createLogger();
   ```
   **Refactor minimo:** atual `log = { info, warn, error }` vira `createLogger()` sem extra; tests existentes continuam passando se chamarem `log.info('msg')`. Verificar.

4. **Unit tests novos em `tests/unit/log.test.ts` (+4 minimo):**
   - `log.child({foo:1}).info('msg')` emite log com `foo:1`
   - `log.child({foo:1}).child({bar:2}).info('msg')` emite log com **ambos** (`foo:1, bar:2`)
   - `log.child({foo:1}).info('msg', {foo:2})` emite log com `foo:2` (fields override extra)
   - `log.child({url: 'postgres://user:secret@host/db'}).info('test')` redacta URL no extra emitido (redaction continua funcional via emit)
   - **Bonus:** chamar `log.child({a:1})` duas vezes retorna instancias separadas (testar via spies que recebem chamadas distintas)
   - **Bonus:** `log.child({timestamp: 'fake'})` NAO override do `timestamp` ISO real — porque `emit` sobrescreve `timestamp/level/msg` APOS o spread de fields (verificar; pode precisar tweak no `emit`)

5. **Verificacao:**
   ```bash
   npm run typecheck && npm run lint && npm run test:unit -- --run
   ```
   Esperado: 237 → ~242 unit tests (4-5 novos).

**Acceptance:**
- [ ] `npm run typecheck && lint` zero
- [ ] +4 unit tests verde
- [ ] `log` existing API (info/warn/error) ainda funciona — sem regressao em 6 tests pre-existentes
- [ ] Redaction de DATABASE_URL funciona tanto em `fields` quanto em `extra` do child
- [ ] Cobertura `src/log.ts` mantida em 100% (com novo branch para child)

---

## T01-2 — `requestId` UUID v4 por tool call + start/complete logs no `server.ts`

**Files (2):** `src/server.ts` (modify), `tests/integration/server.test.ts` (modify)

**Actions (6):**

1. **Importar `randomUUID` de `node:crypto`** em `src/server.ts`:
   ```ts
   import { randomUUID } from 'node:crypto';
   ```

2. **Modificar `CallToolRequestSchema` handler:**
   ```ts
   server.setRequestHandler(CallToolRequestSchema, async (request) => {
     const requestId = randomUUID();
     const reqLog = log.child({ requestId, tool: request.params.name });
     const start = Date.now();
     reqLog.info('tool call start');
     // ... lookup tool ...
     try {
       const result = await tool.handler(request.params.arguments);
       reqLog.info('tool call complete', { durationMs: Date.now() - start });
       return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
     } catch (err) {
       reqLog.error('tool call failed', { durationMs: Date.now() - start, err });
       if (err instanceof McpError) throw err;
       if (err instanceof ZodError) { /* existing ... */ }
       throw new McpError(ErrorCode.InternalError, message);
     }
   });
   ```

3. **Manter retrocompatibilidade**: NAO modificar `ToolDef.handler` signature. Tools continuam recebendo apenas `args: unknown`. `reqLog` fica apenas no escopo do handler do server (visivel via stderr para auditoria, nao injetado em tools por enquanto — D79 deixa parametro `context` deferido). **Decisao pragmatica:** v1 emite logs com `requestId` correlato no nivel server; passar para tool e v1.x se demanda.

4. **Atualizar logs do server start em `src/server.ts`:**
   - `start()` continua emitindo `'server started'` no log raiz (sem requestId — server-level, nao request-level). OK.
   - `stop()` continua emitindo `'server stopped'`. OK.

5. **Modificar `tests/integration/server.test.ts` — adicionar 1 test novo:**
   ```ts
   it('tools/call emits start + complete log with same requestId UUID v4', async () => {
     if (!pg) throw new Error('pg handle missing');
     const { child, stdoutChunks, stderrChunks } = spawnServer({
       DATABASE_URL: pg.url,
       STATEMENT_TIMEOUT_MS: '5000',
       LOG_LEVEL: 'info',
     });
     await waitFor(() => stderrChunks.join('').includes('"msg":"server started"'), 5000, 'server start');
     child.stdin.write('{"jsonrpc":"2.0","method":"tools/call","params":{"name":"list_schemas","arguments":{}},"id":99}\n');
     await waitFor(() => stdoutChunks.join('').includes('"id":99'), 5000, 'tools/call response');
     child.kill('SIGINT');
     await new Promise<void>((resolve) => child.on('exit', () => resolve()));

     const stderr = stderrChunks.join('');
     const startLogs = stderr.split('\n').filter((l) => l.includes('"msg":"tool call start"'));
     const completeLogs = stderr.split('\n').filter((l) => l.includes('"msg":"tool call complete"'));
     expect(startLogs.length).toBeGreaterThanOrEqual(1);
     expect(completeLogs.length).toBeGreaterThanOrEqual(1);

     // Mesmo requestId em start e complete
     const startReqId = JSON.parse(startLogs[0]!).requestId as string;
     const completeReqId = JSON.parse(completeLogs[0]!).requestId as string;
     expect(startReqId).toBe(completeReqId);
     expect(startReqId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

     // tool field tambem presente
     expect(JSON.parse(startLogs[0]!).tool).toBe('list_schemas');
     expect(JSON.parse(completeLogs[0]!).durationMs).toBeGreaterThanOrEqual(0);
   }, 20000);
   ```

6. **Verificacao:**
   ```bash
   PG_VERSION=16 npx vitest run tests/integration/server.test.ts --no-file-parallelism
   npm run test:unit -- --run  # garantir que server.ts pode ser typecheck-ed sem rodar
   ```

**Acceptance:**
- [ ] `npm run typecheck && lint` zero
- [ ] +1 integration test verde em server.test.ts
- [ ] Existing 3 smoke tests continuam verde (tools/list 14 + invalid input + list_schemas)
- [ ] `requestId` UUID v4 valido em ambos start e complete logs
- [ ] `tool` field presente em ambos
- [ ] `durationMs` >=0 em complete

---

## Stop conditions herdadas (spec §6)
- **Stop #1** (child muta logger pai): unit tests com 2 child calls verificam isolamento ✅
- **Stop #2** (redaction de URL falha em extra/fields): test "child com URL" prova redaction ✅
- **Stop #6** (regressao invariantes F01-E01 — stdout 100% JSON-RPC, logs apenas stderr): server.test.ts ja tem assert via JSON parse line por line — manter ✅

## Notas
- `randomUUID()` disponivel desde Node 14.17 — projeto usa Node 22, OK
- UUID v4 format regex: `^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$` (8-4-4-4-12 com `4` na 13a posicao e `8|9|a|b` na 17a)
- Logs `tool call failed` ja existem indiretamente via `log.error('tool execution failed', { tool, err })` em server.ts atual — substituir por chamada via `reqLog` para ganhar requestId
