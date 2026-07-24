# Plan 01 — Shared Utilities (catalog helpers + Zod->JSON Schema)

**Wave:** W1 (sequencial — base de todas as 5 tools)
**Spec sections:** §3 entidades (catalog.ts, inputSchemaFromZod, mappers, assertTableExists); §4 (estrutura); §5 (lint/typecheck/test); §6 stops 1, 4
**Decisoes aplicadas:** D17 (pg_catalog), D18 ($1/$2 params), D19 (Zod), D22 (camelCase), D23 (assertTableExists), D24 (mappers), D25 (inputSchemaFromZod), D27 (FK mapping), D28 (format_type)
**Dependencias:** F01-E01 completo (server, pool, query, types, log)
**Saidas que P02-P05 consomem:** `inputSchemaFromZod`, `assertTableExists`, `formatColumn`, `formatConstraint`, `formatIndex`

## Required Context
- `.planning/phases/F01-E02-schema-tools/spec.md` — §3, §4
- `.planning/phases/F01-E02-schema-tools/decisions.md` — D17, D18, D22-D25, D27, D28
- `.planning/context/domain.md` — pg_catalog overview
- `src/tools/registry.ts` (atual, sera modificado), `src/db/query.ts` (consumido)

---

## T01-1 — `inputSchemaFromZod` helper

**Files (2):** `src/tools/registry.ts` (modify), `tests/unit/registry.test.ts` (new)

**Actions (3):**
1. Em `src/tools/registry.ts`: importar `zodToJsonSchema` de `zod-to-json-schema` e `ZodType` de `zod`; adicionar `export function inputSchemaFromZod<T>(schema: ZodType<T>): Record<string, unknown>` retornando `zodToJsonSchema(schema, { target: 'jsonSchema7', $refStrategy: 'none' }) as Record<string, unknown>` (jsonSchema7 e o que o SDK MCP espera; sem $refs porque MCP clients preferem inline)
2. Unit test cobre: (a) schema simples (`z.object({ x: z.string() })`) retorna `{ type: 'object', properties: { x: { type: 'string' } }, ... }`; (b) schema com defaults preserva `default` no JSON Schema; (c) schema com optional gera `required` correto
3. Verificar `npm run typecheck && npm run lint` zero

**Acceptance:**
- [ ] `inputSchemaFromZod` exportado de `src/tools/registry.ts`
- [ ] 3 unit tests passando
- [ ] Cobertura helper >=90%

---

## T01-2 — Mappers em `src/db/catalog.ts`

**Files (2):** `src/db/catalog.ts` (new), `tests/unit/catalog.test.ts` (new)

**Actions (4):**
1. `formatColumn(row: { name, type, nullable, default, position })`: row vem com snake_case do catalog (`attname`, `atttypid` ja formatado, `attnotnull`, `pg_attrdef`, `attnum`); helper recebe **shape ja unificado** (caller normaliza) e retorna `{ name, type, nullable, default, position }` em camelCase com types tipados (`{ name: string; type: string; nullable: boolean; default: string | null; position: number }`)
2. `formatConstraint(row)`: shape `{ name, type: 'PRIMARY KEY'|'UNIQUE'|'FOREIGN KEY'|'CHECK', columns: string[], definition?: string }`. Caller responsavel por traduzir `contype` ('p'/'u'/'f'/'c') -> string; mapper apenas pega a row ja normalizada e devolve com tipo restrito
3. `formatIndex(row)`: shape `{ name: string, columns: string[], unique: boolean, method: string }` (table/schema ficam de fora porque list_indexes adiciona depois)
4. Unit tests com fixture rows: 5+ casos cobrindo cada mapper, incluindo default null, columns vazias, type 'CHECK' com definition

**Acceptance:**
- [ ] 3 mappers exportados nominalmente
- [ ] Unit tests cobertura >=90% do `catalog.ts` (so mappers ate aqui)
- [ ] `npm run typecheck && npm run lint` zero

---

## T01-3 — `assertTableExists` + integration test

**Files (2):** `src/db/catalog.ts` (extend), `tests/integration/db/catalog.test.ts` (new)

**Actions (5):**
1. `assertTableExists(schema: string, table: string): Promise<{ oid: number }>`. Query: `SELECT c.oid::int AS oid FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = $1 AND c.relname = $2 AND c.relkind IN ('r','p')` (`'r'` regular, `'p'` partitioned). Se zero rows -> `throw new McpError(ErrorCode.InvalidParams, 'Tabela nao encontrada: ${schema}.${table}', { code: 'TABLE_NOT_FOUND' })`
2. Re-usar `query()` de `src/db/query.ts`; ele ja faz wrap de erros via `wrapDbError`
3. Integration test #1: tabela existente retorna oid > 0
4. Integration test #2: schema valido + table inexistente -> McpError com `data.code === 'TABLE_NOT_FOUND'`
5. Integration test #3: schema inexistente + qualquer table -> tambem `TABLE_NOT_FOUND` (uniforme; nao precisa distinguir "schema not found" de "table not found" no v1)

**Acceptance:**
- [ ] Integration test (`PG_VERSION=16 npm run test:integration -- tests/integration/db/catalog.test.ts`) verde
- [ ] Cobertura `src/db/catalog.ts` >=80%

---

## Stop conditions herdadas (spec §6)
- Se `assertTableExists` retornar oid 0 em casos validos, parar — pode ser bug no `pg_class.oid` cast
- Se zod-to-json-schema gerar shape rejeitado pelo SDK MCP, parar e considerar adapter custom (`{ target: 'openApi3' }` ou similar)
