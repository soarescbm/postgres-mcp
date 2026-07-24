# Quick Mode — F01-E02 Review Fixes

**Executado em:** 2026-05-18
**Status:** ✅ COMPLETE
**Origem:** code-review F01-E02 (2 MED) + qa-report F01-E02 (2 gaps importantes)

## Mudancas aplicadas

### Codigo (3 arquivos)
1. **`src/tools/list-indexes.ts:22-32`** — ARRAY subquery substituida: `pg_catalog.pg_get_indexdef(i.indexrelid, k.ord::int, true)` em vez de JOIN com `pg_attribute`. Expression indexes (`lower(email)`) agora retornam o texto da expressao em vez de `columns: []`.
2. **`src/tools/describe-table.ts`** — duas mudancas:
   - `queryIndexes` (linha ~167) — mesma migracao para `pg_get_indexdef`.
   - `queryOtherConstraints` (linhas 141-173) — adicionado `CASE WHEN contype='u' THEN ARRAY(... con.conkey ...) ELSE ARRAY[]::text[] END`. UNIQUE agora retorna colunas; CHECK continua `[]` (definicao basta para a expressao).
3. **`src/server.ts:13,17-22,55-61`** — import `ZodError` de `zod`; helper `formatZodIssues`; catch dedicado no `CallToolRequestSchema` handler que converte `ZodError` em `McpError(ErrorCode.InvalidParams, ..., { code: 'INVALID_INPUT' })`. Antes propagava como unhandled rejection.

### Testes (2 arquivos)
4. **`tests/integration/tools/list-indexes.test.ts`** — duas adicoes:
   - `CREATE INDEX idx_products_lower_sku ON public.products (lower(sku))` no `beforeAll`.
   - Novo teste `returns expression text for expression indexes` valida `Array.isArray(columns) === true`, length 1, regex contra `lower` e `sku`.
   - Assert `Array.isArray(composite?.columns)` adicionado ao teste existente de composite (cobre gap QA #3 — stop-condition `name[]`).
5. **`tests/integration/server.test.ts`** — novo teste end-to-end via spawn: `tools/call describe_table {table: 123}` retorna JSON-RPC error com `code === -32602` (InvalidParams), mensagem contem `describe_table` e `table`, e stderr **nao** contem `UnhandledPromiseRejection`. Cobre gap QA #4.

## Verificacao

| Gate | Resultado |
|---|---|
| `npm run typecheck` | ✅ exit 0 |
| `npm run lint` | ✅ exit 0 (zero warnings) |
| `npm run test:unit -- --run` | ✅ **97 tests** passed em 8 files, 196ms |
| `PG_VERSION=16 npm run test:integration -- --run --no-file-parallelism` | ✅ **51 tests** passed em 10 files, 18.89s (era 49 — **+2 novos** integration: expression index + ZodError) |
| **Total** | **148 tests verde (97 unit + 51 integration)** |

## Decisoes implementadas

- **Expression indexes:** escolhido `pg_get_indexdef(idx, col_pos, pretty)` em vez de adicionar coluna separada `expressionDef` — uma chamada cobre colunas reais e expressoes de forma uniforme, mantem o tipo `Index.columns: string[]` estavel.
- **UNIQUE columns em describe_table:** CHECK ficou `[]` intencionalmente; o `con.conkey` para CHECK so traz as colunas referenciadas na expressao, sem ordem estavel, e a `definition` ja descreve a expressao completa.
- **ZodError -> InvalidParams:** payload `data.code = 'INVALID_INPUT'` segue padrao dos outros mappings semanticos em `src/db/errors.ts` (TABLE_NOT_FOUND, QUERY_TIMEOUT, etc.).

## Findings nao aplicados (LOWs)
Mantidos para release pos-F02 — todos cosmeticos ou edge case raro:
- LOW #1-3 do code-review F01-E02 (nao explicitados no resumo retornado pelo agent)
- Nice-to-have QA: case-sensitive schema names em list_schemas, branches de fallback em `FK_ACTION_MAP`

## Proximo passo recomendado
👉 `/pwdev-code:review F01-E03` para fechar a divida de review de E03 antes de avancar para F02-E04.
