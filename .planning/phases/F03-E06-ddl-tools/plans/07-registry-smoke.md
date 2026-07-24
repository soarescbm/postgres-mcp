# Plan 07 — Registry + smoke MCP estendido (14 tools)

**Wave:** W3 (sequencial; depende de W2 inteira)
**Feature(s) cobertas:** integracao final FT16-FT20 no servidor MCP
**Spec sections:** §4 estrutura barrel; §5 smoke MCP "tools/list retorna 14 tools"; §8 DoD smoke functional
**Decisoes aplicadas:** D69 (smoke estendido); pattern herdado de F02-E05 P05
**Dependencias:** P02-P06 completos (5 tools exportadas)

## Required Context
- `.planning/phases/F03-E06-ddl-tools/spec.md` — §4 (estrutura tools/index.ts), §5 (smoke MCP), §8 (DoD)
- `src/tools/index.ts` (estado atual: 9 tools)
- `tests/integration/server.test.ts` (estado atual: `EXPECTED_TOOL_NAMES` com 9 nomes, `expect(tools.length).toBe(9)`)
- `src/tools/{create-table,alter-table,drop-table,create-index,drop-index}.ts` (de W2)

---

## T07-1 — Update `tools/index.ts` + `server.test.ts` para 14 tools

**Files (2):** `src/tools/index.ts` (modify), `tests/integration/server.test.ts` (modify)

**Actions (5):**

1. **`src/tools/index.ts`** — adicionar 5 imports e tools ao array:
   ```ts
   import { tool as alterTable } from './alter-table.js';
   import { tool as createIndex } from './create-index.js';
   import { tool as createTable } from './create-table.js';
   import { tool as dropIndex } from './drop-index.js';
   import { tool as dropTable } from './drop-table.js';
   // ... 9 existing ...
   export const tools: ToolDef[] = [
     alterTable, createIndex, createTable, deleteRows, describeTable,
     dropIndex, dropTable, insertRow, listConstraints, listIndexes,
     listSchemas, listTables, runSelect, updateRows,
   ];
   ```
   Ordem alfabetica de `name` para parear com a saida de `tools/list`.

2. **`tests/integration/server.test.ts`** — atualizar:
   - `EXPECTED_TOOL_NAMES` com 14 nomes em ordem alfabetica:
     ```ts
     const EXPECTED_TOOL_NAMES = [
       'alter_table',
       'create_index',
       'create_table',
       'delete_rows',
       'describe_table',
       'drop_index',
       'drop_table',
       'insert_row',
       'list_constraints',
       'list_indexes',
       'list_schemas',
       'list_tables',
       'run_select',
       'update_rows',
     ];
     ```
   - `expect(response?.result?.tools.length).toBe(14)` (era 9)
   - Atualizar descricao do test: `'tools/list returns 14 tools...'`

3. **Documentar retroativamente** em `.planning/phases/F01-E02-schema-tools/execution/00-summary.md`:
   - Adicionar nota datada: `Atualizado em 2026-05-24 (F03-E06): contrato agora 14 tools (+ create_table, alter_table, drop_table, create_index, drop_index). EXPECTED_TOOL_NAMES atualizado em server.test.ts.`

4. **Verificacao completa:**
   ```bash
   cd /Users/paulosoares/Projetos/postgres-mcp
   npm run typecheck && npm run lint && npm run build
   PG_VERSION=16 npm run test:integration -- --run --no-file-parallelism
   ```
   Confirmar que **toda a suite integration permanece verde** (regressao zero em F01 + F02 + 5 tools novas).

5. **Smoke functional manual (opcional, recomendado apos verify)**:
   ```bash
   docker compose up -d
   set -a; source .env; set +a
   node dist/index.js < <(printf '%s\n' \
     '{"jsonrpc":"2.0","method":"tools/list","id":1}' \
     '{"jsonrpc":"2.0","method":"tools/call","params":{"name":"create_table","arguments":{"name":"smoke_t","columns":[{"name":"id","type":"serial","primary_key":true},{"name":"name","type":"text"}],"confirm":false}},"id":2}' \
     '{"jsonrpc":"2.0","method":"tools/call","params":{"name":"drop_table","arguments":{"table":"users","confirm":false}},"id":3}') | head -10
   docker compose down
   ```

## Acceptance
- [ ] `npm run typecheck && npm run lint && npm run build` zero erros
- [ ] `tools/list` retorna 14 tools com nomes esperados em ordem alfabetica
- [ ] Suite integration completa verde (esperado: ~115+ integration tests com 5 novos arquivos)
- [ ] Suite unit completa verde (esperado: ~209+ unit tests)
- [ ] **Total: ~325 tests verde** (era 265 → +60 estimados)

## Output
Reporte:
- Arquivos modificados (lista absoluta)
- Diff resumo
- Resultado `tools/list`: 14 nomes confirmados
- Total tests apos P07
- Tempo total do `test:integration`
- Stop conditions disparadas (se houver)

---

## Notas
- F03-E06 conclui o PRD MUST v1 (14 tools)
- Apos verify APPROVED de F03-E06, projeto pode passar para F04 (hardening): matriz Postgres 13-16 + smoke ponta-a-ponta + observability
- Se algum tool nao responder a `tools/call` apesar de `tools/list` retornar 14, investigar export em `src/tools/<name>.ts` ou import em `index.ts`
