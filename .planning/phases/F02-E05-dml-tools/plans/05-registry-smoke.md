# Plan 05 — Registry + smoke MCP estendido (9 tools)

**Wave:** W3 (sequencial; depende de W2 inteira)
**Feature(s) cobertas:** integracao final FT13/FT14/FT15 no servidor MCP
**Spec sections:** §4 estrutura barrel; §5 smoke MCP "tools/list retorna 9 tools"; §8 DoD smoke functional end-to-end
**Decisoes aplicadas:** D49 (3 tools em paralelo no registry); padrao herdado de F01-E02 P05 (registry + smoke)
**Dependencias:** P02 + P03 + P04 completos (`insert_row`, `update_rows`, `delete_rows` exportadas)

## Required Context
- `.planning/phases/F02-E05-dml-tools/spec.md` — §4 (estrutura tools/index.ts) + §5 (smoke MCP) + §8 (DoD smoke functional)
- `src/tools/index.ts` (estado atual: 6 tools — describe_table, list_constraints, list_indexes, list_schemas, list_tables, run_select)
- `tests/integration/server.test.ts` (estado atual: `EXPECTED_TOOL_NAMES` com 6 nomes, assert `tools.length === 6`)
- `src/tools/insert-row.ts` (de P02)
- `src/tools/update-rows.ts` (de P03)
- `src/tools/delete-rows.ts` (de P04)

---

## T05-1 — Update `tools/index.ts` + `server.test.ts` para 9 tools

**Files (2):** `src/tools/index.ts` (modify), `tests/integration/server.test.ts` (modify)

**Actions (5):**
1. `src/tools/index.ts`: adicionar 3 imports e tools ao array `tools`:
   ```ts
   import { tool as insertRow } from './insert-row.js';
   import { tool as updateRows } from './update-rows.js';
   import { tool as deleteRows } from './delete-rows.js';
   // ... existing 6 ...
   export const tools: ToolDef[] = [
     describeTable, listConstraints, listIndexes, listSchemas, listTables, runSelect,
     insertRow, updateRows, deleteRows,
   ];
   ```
   Manter ordem alfabetica internamente OU pela ordem do roadmap — escolher uma e ser consistente. **Decisao:** ordem alfabetica de `name` para parear com a saida de `tools/list` (que ja vem ordenada).
2. `tests/integration/server.test.ts`: atualizar constante `EXPECTED_TOOL_NAMES` para incluir os 3 nomes novos (em ordem alfabetica):
   ```ts
   const EXPECTED_TOOL_NAMES = [
     'delete_rows',
     'describe_table',
     'insert_row',
     'list_constraints',
     'list_indexes',
     'list_schemas',
     'list_tables',
     'run_select',
     'update_rows',
   ];
   ```
   E atualizar a expectativa `expect(response?.result?.tools.length).toBe(9)` (era 6).
3. Adicionar ao smoke test um novo case opcional (mas recomendado): `tools/call insert_row` end-to-end via spawn — provar que a tool registrada responde ao protocolo MCP completo. Setup similar ao `tools/call list_schemas` existente (linha 130 do arquivo atual):
   ```ts
   it('tools/call insert_row preview returns mode=preview without mutating', async () => {
     // criar tabela t no pg do beforeAll
     // chamar tools/call insert_row {table:'t', values:{name:'a'}, confirm:false}
     // assertar response.mode === 'preview' e count(*) FROM t === 0
   });
   ```
   **Decisao:** opcional — se P02 ja tem o test isolado, o caminho via spawn so adiciona verificacao do protocolo. Adicionar **apenas se** o tempo total do server.test.ts ficar < 30s.
4. Verificar que `describe`, `list_*`, `run_select` continuam respondendo no `tools/call` (sem regressao). Rodar suite completa:
   ```bash
   PG_VERSION=16 npm run test:integration -- --run --no-file-parallelism
   ```
5. Atualizar o desvio retroativo registrado em `F01-E02-schema-tools/execution/00-summary.md` (linha sobre o contrato smoke: `[] → 5 → 6 → 9 tools`). Adicionar nota datada com `2026-05-24` e ref a F02-E05.

**Acceptance:**
- [ ] `npm run typecheck && npm run lint` zero
- [ ] `tools/list` retorna **9 tools** com nomes esperados em ordem alfabetica
- [ ] `tools/call` para qualquer das 9 tools responde com JSON-RPC valido (regressao zero em F01)
- [ ] Suite completa: **~245-253 tests verde** total (208 base + ~3 catalog + ~20 dml-sql + 7+ insert + 6+ update + 7+ delete + 0-1 smoke estendido)
- [ ] `node dist/index.js` aceita `tools/call insert_row {confirm:false}` retornando preview valido (smoke manual)

---

## Smoke functional manual (apos T05-1 done — opcional mas recomendado)

```bash
docker compose up -d
docker compose exec -T postgres psql -U postgres_mcp -d postgres_mcp_dev < scripts/seed.sql
set -a; source .env; set +a
node dist/index.js &
PID=$!
# tools/list — esperar 9 tools
echo '{"jsonrpc":"2.0","method":"tools/list","id":1}' | ...
# insert_row preview
echo '{"jsonrpc":"2.0","method":"tools/call","params":{"name":"insert_row","arguments":{"table":"users","values":{"email":"new@e.com","name":"New"},"confirm":false}},"id":2}' | ...
# delete_rows preview com FK warnings
echo '{"jsonrpc":"2.0","method":"tools/call","params":{"name":"delete_rows","arguments":{"table":"users","where":{"id":1},"confirm":false}},"id":3}' | ...
kill -INT $PID
docker compose down
```

Documentar saidas no execution summary (similar ao smoke das fases anteriores).

---

## Stop conditions herdadas (spec §6)
- Nao aplicaveis especificamente a este plan — todas ja cobertas em P01-P04
- Edge case: se `tools/list` retornar 9 mas alguma das tools nao responder via `tools/call`, problema de import/export em `index.ts` — investigar
