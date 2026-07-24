# spec.md — F02-E05 DML Tools

**Phase slug:** `F02-E05-dml-tools`
**Foco:** tools MCP de mutacao (`insert_row`, `update_rows`, `delete_rows`) com dry-run obrigatorio, consumindo o framework de F02-E04
**Features cobertas:** FT13 (insert_row), FT14 (update_rows), FT15 (delete_rows)
**Entrada:** F02-E04 verificado (APPROVED, 2026-05-24) — `withDryRun`, `escapeIdent`, `escapeQualifiedRef`, `estimateAffected`, `previewPlan`, `listAffectedDependencies` disponiveis
**Saida esperada:** 3 tools registradas em `src/tools/index.ts` (total 9 tools); cada uma com integration tests provando contrato dry-run; novo helper `dml-sql.ts` com builders; novo metodo `findRequiredColumns` em `catalog.ts`

---

## 1. Persona

Engenheiro TypeScript senior + DBA Postgres familiarizado com:
- Composicao segura de SQL DML usando placeholders `$1..$N` e identifier escaping
- Diferenca entre `INSERT ... VALUES`, `INSERT ... DEFAULT VALUES`, `UPDATE ... SET ... WHERE`, `DELETE FROM ... WHERE`
- `pg_attribute.attnotnull` + `pg_attrdef` para detectar colunas required sem default
- Padrao "preview vs execute" de F02-E04 — preview NUNCA executa a mutacao
- Validacao Zod com `.strict()` + `.refine()` para refinos custom (rejeitar where vazio)

Skills ativas: nenhuma adicional alem do que esta em `.planning/context/` e CLAUDE.md.

---

## 2. Objective

Entregar **3 tools MCP de mutacao** consumindo o framework de F02-E04, em 4 entregaveis verificaveis:

1. `insert_row({ table, schema?, values, returning?, confirm })` insere uma row, retorna preview com warnings de NOT NULL ou executed com `RETURNING` aplicado. Test E2E: insert simples (count 0→1) + INSERT DEFAULT VALUES + RETURNING customizado.
2. `update_rows({ table, schema?, set, where, confirm })` atualiza N rows, rejeita where vazio com `MISSING_WHERE`, retorna preview com `estimatedRows` e plan ou executed com `affectedRows`. Test E2E: update 1 row, update N rows, where vazio rejeitado, FK violation mapeada.
3. `delete_rows({ table, schema?, where, confirm })` deleta N rows, rejeita where vazio, retorna preview com `estimatedRows` + FK warnings ou executed com `affectedRows`. Test E2E: delete 1, delete N, FK warnings visiveis no preview, FK violation em execute.
4. Helper `src/db/dml-sql.ts` exporta `buildInsertSql/buildUpdateSql/buildDeleteSql` testados isoladamente (unit) — DRY entre tools e base para futuras DML extensions.

---

## 3. Inputs

### Entidades novas
| Nome | Local | Responsabilidade |
|---|---|---|
| `buildInsertSql` | `src/db/dml-sql.ts` (new) | `(schema, table, values, returning) => { sql, params }` — monta `INSERT INTO "schema"."table" (...) VALUES ($1..) RETURNING ...`. Suporta `values = {}` -> `INSERT ... DEFAULT VALUES` |
| `buildUpdateSql` | `src/db/dml-sql.ts` | `(schema, table, set, where) => { sql, params, whereSql, whereParams }` — monta `UPDATE "schema"."table" SET "col" = $N WHERE "col" = $M ...`. Retorna tambem `whereSql/whereParams` para reuso em `estimateAffected` |
| `buildDeleteSql` | `src/db/dml-sql.ts` | `(schema, table, where) => { sql, params, whereSql, whereParams }` — monta `DELETE FROM "schema"."table" WHERE ...`. Mesma estrutura de retorno que update |
| `buildWhereClause` | `src/db/dml-sql.ts` (helper interno) | `(where, startIndex) => { sql, params }` — converte `{col: val}` em `"col" = $N AND ...`; `null` vira `IS NULL`; `startIndex` permite append apos os params de SET |
| `findRequiredColumns` | `src/db/catalog.ts` (extend) | `(oid) => Promise<Array<{ name: string; hasDefault: boolean }>>` — consulta `pg_attribute` JOIN `pg_attrdef`; retorna colunas com `attnotnull = true` |
| `tool` (3x) | `src/tools/{insert-row,update-rows,delete-rows}.ts` (new) | Orchestration: Zod parse → `assertTableExists` → `withDryRun(...)` → retorno padrao MCP |

### Input schemas (Zod)

**`insert_row`:**
```ts
z.object({
  table: z.string().min(1),
  schema: z.string().default('public'),
  values: z.record(z.unknown()),         // permite vazio (DEFAULT VALUES)
  returning: z.array(z.string()).default(['*']),
  confirm: z.boolean().default(false),
}).strict()
```

**`update_rows`:**
```ts
z.object({
  table: z.string().min(1),
  schema: z.string().default('public'),
  set: z.record(z.unknown()).refine(o => Object.keys(o).length > 0, 'set must not be empty'),
  where: z.record(z.unknown()).refine(o => Object.keys(o).length > 0, 'where must not be empty'),
  confirm: z.boolean().default(false),
}).strict()
```

**`delete_rows`:**
```ts
z.object({
  table: z.string().min(1),
  schema: z.string().default('public'),
  where: z.record(z.unknown()).refine(o => Object.keys(o).length > 0, 'where must not be empty'),
  confirm: z.boolean().default(false),
}).strict()
```

### Regras invariantes
- Cada tool chama `assertTableExists(schema, table)` ANTES de construir SQL — 404 cedo (heranca D23)
- `confirm` validado por Zod como `boolean` primitivo — pre-condicao do framework (D-MED4 de E04)
- `withDryRun` consumido pelo padrao documentado em F02-E04 P02 summary (`build/preview/execute`)
- Identifiers via `escapeIdent`/`escapeQualifiedRef`; valores via `$N` placeholders (sem excecao)
- `null` em where vira `IS NULL`; `null` em set/values vira `$N` literal NULL (passa para pg como NULL)
- Empty `values` em insert → `INSERT INTO ... DEFAULT VALUES [RETURNING ...]`
- Empty `set` em update → reject `MISSING_SET` antes do build (via Zod refine)
- Empty `where` em update/delete → reject `MISSING_WHERE` (via Zod refine — protecao R-01)

### Output (preview)
```json
{ "mode": "preview", "sql": "INSERT INTO ...", "estimatedRows": 1, "plan": {...}, "warnings": ["..."] }
```

### Output (executed — insert com RETURNING)
```json
{ "mode": "executed", "sql": "INSERT INTO ...", "affectedRows": 1, "durationMs": 8, "result": [{"id": 42, "name": "..."}] }
```

### Output (executed — update/delete)
```json
{ "mode": "executed", "sql": "UPDATE ...", "affectedRows": 3, "durationMs": 12 }
```

---

## 4. Output Format

### Estrutura adicionada
```
src/
├── db/
│   ├── catalog.ts        # EXTEND: + findRequiredColumns(oid)
│   └── dml-sql.ts        # NEW: buildInsertSql / buildUpdateSql / buildDeleteSql + buildWhereClause
└── tools/
    ├── index.ts          # MODIFY: registrar 3 tools novas (6 -> 9)
    ├── insert-row.ts     # NEW
    ├── update-rows.ts    # NEW
    └── delete-rows.ts    # NEW

tests/
├── unit/
│   └── dml-sql.test.ts                    # NEW: testes puros dos 3 builders + buildWhereClause
└── integration/
    ├── server.test.ts                     # MODIFY: tools/list espera 9 tools (era 6)
    └── tools/
        ├── insert-row.test.ts             # NEW
        ├── update-rows.test.ts            # NEW
        └── delete-rows.test.ts            # NEW
```

### Convencoes
- Output preview/executed segue exatamente o discriminated union `DryRunResult<T>` exportado de `src/db/dry-run.ts`
- Strings de SQL no codigo construido devem ser legiveis em logs (uma linha; sem indent extra)
- Tools usam `defineTool` + `inputSchemaFromZod` (padrao F01-E02)

---

## 5. Quality Criteria

### Build & lint
- [ ] `npm run typecheck` zero erros
- [ ] `npm run lint` zero warnings

### Unit tests
- [ ] `tests/unit/dml-sql.test.ts` — minimo 20 casos:
  - `buildInsertSql`: values multi-col, values com null, values vazio (DEFAULT VALUES), returning default ['*'], returning customizado, schema/table com `"` escapado, params ordenados
  - `buildUpdateSql`: set 1/N cols, where 1/N cols, where com null (IS NULL), params numerados corretos entre SET e WHERE
  - `buildDeleteSql`: where 1/N cols, where com null, params corretos
  - `buildWhereClause`: `{}` retorna empty/no-where, `{x:null}` gera `IS NULL`, mix de null + value

### Integration tests (Postgres real via Testcontainers)
- [ ] `tests/integration/tools/insert-row.test.ts` — minimo 7 testes:
  - Happy path: INSERT 1 row, COUNT before/after
  - Preview NAO insere (defesa em profundidade — count idempotente)
  - RETURNING customizado retorna so colunas pedidas
  - DEFAULT VALUES (values vazio) com tabela de seq+defaults
  - Warning NOT NULL — coluna required ausente em values
  - FK violation -> `CONSTRAINT_VIOLATION` + `pgCode: '23503'`
  - Tabela inexistente -> `TABLE_NOT_FOUND` (via `assertTableExists`)

- [ ] `tests/integration/tools/update-rows.test.ts` — minimo 6 testes:
  - Happy path: UPDATE 1 row, count consistente
  - UPDATE N rows (where seletivo)
  - Preview NAO altera (defesa em profundidade)
  - Where vazio rejeitado com `MISSING_WHERE`
  - Set vazio rejeitado com `MISSING_SET`
  - FK violation em update de coluna referenciada

- [ ] `tests/integration/tools/delete-rows.test.ts` — minimo 7 testes:
  - Happy path: DELETE 1, COUNT before/after
  - DELETE N (where seletivo)
  - Preview NAO remove
  - Where vazio rejeitado
  - FK warnings em preview quando outras tabelas apontam para esta
  - FK violation em execute (RESTRICT) -> `CONSTRAINT_VIOLATION` + `23503`
  - CASCADE: delete em pai remove filhos (verificavel via COUNT)

### Smoke MCP estendido
- [ ] `tests/integration/server.test.ts` — `tools/list` retorna **9 tools** (era 6). Lista: `describe_table, delete_rows, insert_row, list_constraints, list_indexes, list_schemas, list_tables, run_select, update_rows` (ordenada alphabeticamente)
- [ ] Smoke `tools/call insert_row` end-to-end (opcional, mas recomendado)

### Cobertura
- [ ] `src/db/dml-sql.ts` >= 95% (puro; baixa tolerancia)
- [ ] `src/tools/insert-row.ts`, `update-rows.ts`, `delete-rows.ts` >= 85%
- [ ] `src/db/catalog.ts` continua >= 95% (extensao com `findRequiredColumns` adiciona ~5 statements)
- [ ] Cobertura global >= 78% (subir do atual 77.43%)

---

## 6. Stop Conditions (minimo 5)

1. **Tool de mutacao executa em modo preview** — `confirm: false` resulta em row inserida/atualizada/removida. Defesa em profundidade: cada integration test inclui assert de count idempotente. Falha = stop imediato, rever consumo de `withDryRun`.
2. **`buildWhereClause` permite empty refine bypass** — se test passar com `where: {}` chegando ao builder, parar e adicionar guard adicional no builder (alem do Zod refine).
3. **`MISSING_WHERE` nao impede execucao** — se test "where vazio rejeitado" passar mas execucao chegar ao Postgres, parar e revisar Zod parse path.
4. **Identifier injection via key de `values`/`set`/`where`** — chave maliciosa (`'col"; DROP TABLE--'`) precisa virar `"col"";DROP TABLE--"` (quoted). Test obrigatorio em unit do `buildWhereClause`.
5. **NOT NULL warning fica vazio quando coluna esta faltando** — test que `findRequiredColumns` retorna coluna required, mas warning nao e emitido — bug de match. Parar e revisar comparacao de keys.
6. **`assertTableExists` nao roda antes de build** — usuario recebe erro Postgres `42P01` (mapped pelo `wrapDbError`) em vez de `TABLE_NOT_FOUND` semantico via `InvalidParams`. Aceitavel mas degrada DX — corrigir.
7. **Cobertura `dml-sql.ts` < 90%** — modulo de seguranca; baixa tolerancia. Parar e ampliar testes.

---

## 7. Prohibitions

### Especificas a F02-E05
- ❌ Concatenar key de `values`/`set`/`where` em SQL sem `escapeIdent` (D45 herdada)
- ❌ Passar `where` ou `set` raw do user para `estimateAffected.where` — caller monta a string via `buildWhereClause` (D HIGH de E04 — sem interpolacao de input)
- ❌ Implementar operadores avancados (`gt/lt/in/like/raw SQL`) no `where` — v1.x
- ❌ Aceitar `confirm: 'true'` (string) — Zod boolean obrigatorio (pre-condicao do framework)
- ❌ Skipar `assertTableExists` por performance — 404 cedo e contrato
- ❌ `RETURNING` em update_rows / delete_rows em v1 — roadmap nao lista
- ❌ Bulk insert (array de values) — v1 e single-row
- ❌ Multi-statement em qualquer build — invariante do projeto

### Globais (heranca)
- ❌ `console.log` runtime, default exports, `as any` sem `// reason:`, vazar `DATABASE_URL`
- ❌ Abrir transacao implicita em tools — statement atomico (D41 herdado)

---

## 8. Definition of Done

```bash
npm ci
npm run typecheck                        # zero
npm run lint                             # zero
npm run build                            # dist/ gerado

npm run test:unit -- --run               # verde, inclui +20 dml-sql.test.ts

PG_VERSION=16 npm run test:integration -- --run --no-file-parallelism
# inclui 7+ insert-row + 6+ update-rows + 7+ delete-rows + smoke estendido 9 tools

npm run test:coverage                    # global >=78%; dml-sql.ts >=95%; tools/*.ts >=85%
```

### Verificacao funcional end-to-end (manual ou smoke test)
1. `node dist/index.js` aceita `tools/list` retornando 9 tools
2. `tools/call insert_row { table: "t", values: {name: "a"}, confirm: false }` → response `{mode: "preview", sql: "INSERT INTO ...", estimatedRows: 1, warnings: []}`
3. Mesmo call com `confirm: true` → `{mode: "executed", affectedRows: 1, result: [{...}]}` e `SELECT count(*) FROM t` reflete +1
4. `tools/call update_rows { table: "t", set: {name: "b"}, where: {}, confirm: false }` → JSON-RPC error `code: -32602`, `data.code: 'MISSING_WHERE'`
5. `tools/call delete_rows { table: "users", where: {id: 1}, confirm: false }` (com seed.sql aplicado) → response `{mode: "preview", estimatedRows: 1, warnings: ["Other table references this: public.posts via posts_user_id_fkey", "Other table references this: public.comments via comments_user_id_fkey"]}`

### Definition of test real (heranca de D46)
- Cada tool tem ao menos 1 integration test que mede `COUNT(*)` antes e depois em modo preview e prova `before === after`
- Cada tool tem ao menos 1 integration test em modo executed que prova `count` reflete a mutacao (insert+1, update muda valor, delete-N)
- Falha de qualquer um e considerada stop condition #1 e bloqueia avanco para F03

---

## Notas

- F02-E05 finaliza F02. Apos verify APPROVED, F03 (DDL: create_table/alter_table/drop_table/create_index/drop_index) pode comecar — reutiliza `withDryRun`, `escapeIdent`, `listAffectedDependencies` exatamente como F02-E05 faz.
- Pattern documentado em `.planning/phases/F02-E04-dry-run-framework/execution/02-summary.md` (bloco "Notas para F02-E05") deve ser seguido literalmente nas 3 tools.
- `findRequiredColumns` em `catalog.ts` e infraestrutura — reutilizavel em F03 `create_table` para auto-sugerir colunas obrigatorias.
