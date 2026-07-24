# Execution Summary — F01-E02 Schema Tools (all 5 plans)

**Executado em:** 2026-05-17
**Status:** ✅ done (P01-P05)
**Tempo total estimado:** ~30 min (P01 ~3min + P02-P04 paralelos ~10min + P05 ~5min + gates ~5min)

## Plans completados
- **P01** Shared Utilities — `inputSchemaFromZod` + `src/db/catalog.ts` (mappers + `assertTableExists`)
- **P02** list_schemas + list_tables
- **P03** list_indexes + list_constraints
- **P04** describe_table (a tool mais densa, 5 queries paralelas via `Promise.all`)
- **P05** Registry populado (5 tools) + smoke test estendido (2 cases: tools/list count + tools/call list_schemas)

## Gates finais
- [x] `npm run typecheck` exit 0
- [x] `npm run lint` exit 0 (zero warnings)
- [x] `npm run build` exit 0
- [x] `npm run test:coverage --no-file-parallelism` — **86 tests passing em 15 files** (45 unit + 41 integration)
- [x] **Cobertura 70.38% statements / 70.68% lines** (gate F01 alvo 50%, gate F01-E02 alvo 60% global — ambos passados)
- [x] **`src/tools/` em 97.95%** (gate >=70% — superado)
- [x] **`src/db/` em 98.14%**
- [x] `src/log.ts` 100%; `src/env.ts` ~100%
- [x] `src/server.ts` + `src/index.ts` 0% (exercitados via spawn no smoke; comportamento validado funcionalmente — limitacao conhecida do v8 coverage para child processes)

## Stop conditions: 1 disparada, corrigida em <5min
**`pg` retornando `name[]` arrays como strings literais `'{a,b}'` em vez de arrays JS** — descoberto em integration tests de `list_indexes`, `list_constraints` e `describe_table` (10 testes falhando). Root cause: pg-types nao tem parser para o tipo OID `name[]` (resultado de `ARRAY(SELECT a.attname FROM ...)` onde `attname` e tipo `name`). Fix: cast `a.attname::text` dentro de todos os ARRAY subqueries (6 locais — 2 em `list-indexes`/`list-constraints`, 4 em `describe-table`). Apos fix, 41/41 integration verdes.

Esta foi a unica stop-condition disparada em F01-E02 — nao estava listada explicitamente no spec §6 mas se enquadra na categoria "tipo desconhecido em format/parsing" (stop #1 generalizada). Registrar para futuros tools que retornarem arrays de catalog: **sempre** castar para `text[]` para garantir parsing JS.

## Desvios do plan
1. **Stop-condition acima** — fix obvio uma vez identificado; arquivos modificados conforme acima.
2. **`server.test.ts` ganhou Testcontainer** — antes usava DATABASE_URL fake; agora precisa de Postgres real para o segundo test (`tools/call list_schemas`). beforeAll agora faz `npm run build` + `startPg('16')`.
   - **Contrato do smoke test alterado retroativamente:** F01-E01 spec previa `tools/list` retornando `[]`. Apos F01-E02 o test em `tests/integration/server.test.ts` foi atualizado para `EXPECTED_TOOL_NAMES` (5 tools) — e estendido novamente em F01-E03 para 6 tools (`run_select`). Esta linha registra o desvio retroativamente conforme code-review F01-E01 (MED #3, 2026-05-17).
   - **Atualizado em 2026-05-24 (F02-E05):** contrato agora 9 tools (+ `insert_row`, `update_rows`, `delete_rows`). `EXPECTED_TOOL_NAMES` atualizado em `tests/integration/server.test.ts`; `tools.length` assert atualizado para `toBe(9)`.
   - **Atualizado em 2026-05-24 (F03-E06):** contrato agora 14 tools (+ `alter_table`, `create_index`, `create_table`, `drop_index`, `drop_table`). `EXPECTED_TOOL_NAMES` atualizado em `tests/integration/server.test.ts`; `tools.length` assert atualizado para `toBe(14)`.
3. **`list_indexes` output type** — o spec previa `formatIndex` retornando `{name, columns, unique, method}`; o handler do tool retorna `{name, table, schema, columns, unique, method}` (adiciona `table` e `schema` no caminho). Implementacao: query retorna `{ name, table, schema, columns, unique, method }` no shape esperado e os campos extras nao passam pelo `formatIndex` (otimizacao); tests verificam os 6 campos.
4. **Coverage de `src/server.ts` e `src/index.ts` em 0%** — esperado e documentado em P04 summary de F01-E01. Smoke test prova funcionalmente. Se v1.x quiser cobertura, mover smoke para in-process (importar `createServer` e simular transport).

## Arquivos criados
**src/**
- `src/db/catalog.ts` — tipos `Column`/`Constraint`/`Index`/`ConstraintType`, mappers `formatColumn`/`formatConstraint`/`formatIndex`, helper `assertTableExists`
- `src/tools/list-schemas.ts`
- `src/tools/list-tables.ts`
- `src/tools/list-indexes.ts`
- `src/tools/list-constraints.ts`
- `src/tools/describe-table.ts` (com 5 sub-queries paralelas via `Promise.all`)

**tests/unit/**
- `tests/unit/registry.test.ts` — 4 tests para `inputSchemaFromZod`
- `tests/unit/catalog.test.ts` — 8 tests para os mappers

**tests/integration/db/**
- `tests/integration/db/catalog.test.ts` — 3 tests para `assertTableExists`

**tests/integration/tools/**
- `list-schemas.test.ts` — 3 tests
- `list-tables.test.ts` — 7 tests (incl. latency <500ms para 50 tabelas)
- `list-indexes.test.ts` — 6 tests
- `list-constraints.test.ts` — 6 tests
- `describe-table.test.ts` — 8 tests (PK simples, PK composta, FK CASCADE, FK SET NULL composto, UNIQUE+CHECK, multiplos indexes, TABLE_NOT_FOUND)

**Modified:**
- `src/tools/registry.ts` — adicionou `inputSchemaFromZod`
- `src/tools/index.ts` — barrel com 5 tools em ordem alfabetica
- `tests/integration/server.test.ts` — 2 testes agora: (a) tools/list retorna 5 tools com inputSchema valido; (b) tools/call list_schemas retorna content text com array contendo `public`

## Smoke MCP atualizado
```bash
{ printf '%s\n' '{"jsonrpc":"2.0","method":"tools/list","id":1}'; sleep 0.3; } | \
  DATABASE_URL=postgresql://test@127.0.0.1:9999/x timeout 3 node dist/index.js
# stdout: 5 tools listadas
```

## Decisoes-chave aplicadas
- D17 pg_catalog primario: confirmado para todas as queries
- D18 parametros: zero concat de SQL com nomes — todos via `$1`/`$2`
- D19 Zod + inputSchemaFromZod: funcionando; SDK aceita o JSON Schema gerado
- D23 `assertTableExists`: usado por `list_constraints` e `describe_table`, retorna oid reusado nas queries seguintes
- D26 container por arquivo: 9 containers no full integration run, ~17s total (com cache); aceitavel
- D27 FK action mapping: validado em test (`onDelete: 'CASCADE'`, `onDelete: 'SET NULL'`)
- D28 `format_type`: retorna `"text"`, `"integer"`, `"timestamp with time zone"`, etc. corretamente

## Comportamento confirmado em testes
- `list_schemas` exclui `pg_*` e `information_schema` por default
- `list_tables` distingue `table`/`view`/`materialized_view`
- `list_indexes` preserva ordem de colunas em indices compostos
- `list_constraints` detecta PK, UNIQUE, FK, CHECK; FK composta com ordem correta
- `describe_table` retorna shape completo, incluindo FK composta com `ON DELETE SET NULL`, multiplos indexes em ordem alfabetica, e lanca `TABLE_NOT_FOUND` para tabela inexistente
- Smoke test: 5 tools em `tools/list`; `tools/call list_schemas` retorna JSON com `public`

## Proximo passo
F01-E02 done. Pode rodar `/pwdev-code:review` + `/pwdev-code:verify` se quiser fechar o ciclo (ambos opcionais; F01-E01 ja foi sem eles a pedido). Caso contrario:
- `/pwdev-code:design F01-E03` — fechar F01 com o validador SQL (FT09) + run_select (FT10). Decisao de `libpg-query` vs regex sera testada aqui (binding darwin-arm64 — risco aberto).
