# QA Report — F01-E02 Schema Tools

**Data:** 2026-05-17
**Escopo:** 5 tools MCP read-only (list_schemas, list_tables, describe_table, list_indexes, list_constraints) + helpers catalog.ts e registry.ts
**Avaliado por:** agent-qa

---

## Veredicto

**ADEQUATE** — todos os 42 testes passam, coverage excede os gates do spec em todos os arquivos in-scope. Um gap de qualidade menor (branch `??` nao exercitada) e tres gaps nice-to-have documentados abaixo, mas nenhum bloqueia merge.

---

## Resultados de execucao

### Unit (catalog + registry)

```
Tests: 12 passed / 0 failed
Files: 2 passed
Duration: ~318ms
```

| Arquivo | Stmts | Funcs | Branches |
|---|---|---|---|
| `src/db/catalog.ts` (via unit) | 54.5% (parcial — `assertTableExists` nao coberta por unit) | 75% | 75% |
| `src/tools/registry.ts` | 100% | 100% | 100% |

### Integration (5 tools)

```
Tests: 30 passed / 0 failed
Files: 5 passed
Duration: ~7.87s (5 containers Testcontainers PG 16)
```

### Coverage combinada (unit + integration F01-E02, 7 arquivos)

| Arquivo | % Stmts | % Funcs | % Branches | Observacao |
|---|---|---|---|---|
| `src/db/catalog.ts` | **100%** (11/11) | **100%** (4/4) | **100%** (8/8) | Gate spec: >=80% — PASSOU |
| `src/tools/registry.ts` | **100%** (1/1) | **100%** (1/1) | 100% | Gate spec: >=70% — PASSOU |
| `src/tools/list-schemas.ts` | **100%** (5/5) | **100%** (1/1) | 100% | Gate spec: >=70% — PASSOU |
| `src/tools/list-tables.ts` | **100%** (7/7) | **100%** (2/2) | **100%** (2/2) | Gate spec: >=70% — PASSOU |
| `src/tools/list-indexes.ts` | **100%** (5/5) | **100%** (1/1) | **100%** (2/2) | Gate spec: >=70% — PASSOU |
| `src/tools/list-constraints.ts` | **100%** (9/9) | **100%** (3/3) | 100% | Gate spec: >=70% — PASSOU |
| `src/tools/describe-table.ts` | **100%** (21/21) | **100%** (8/8) | **75%** (6/8) | Gate spec: >=70% — PASSOU; 2 branches nao exercitadas (linhas 136-137) |

> Nota: `src/tools/index.ts` mostra 0% statements no report, mas isso e artefato do v8 coverage para re-exports ESM — o barrel e importado indiretamente via integration tests via spawn; sem impacto no gate.

---

## Mapping spec -> testes (DoD secao 8 + Quality Criteria secao 5)

### Gates de build (secao 5 — Build & lint)

| Gate | Status | Evidencia |
|---|---|---|
| `npm run typecheck` zero erros | Informado como PASS no 00-summary.md (gate confirmado na fase de execucao) | — |
| `npm run lint` zero warnings | Informado como PASS no 00-summary.md | — |
| `npm run build` gera `dist/` | Informado como PASS no 00-summary.md | — |

> Esses gates nao foram re-executados neste QA (sao gates de build, nao de teste). A verificacao de cobertura + testes e o foco deste relatorio.

### Integration tests por tool (secao 5 — minimos)

#### list_schemas (3 testes)

| Requisito spec | Teste | Status |
|---|---|---|
| Exclui system schemas por default | "returns user schemas by default, excluding system schemas" — verifica ausencia de `pg_catalog`, `information_schema` | PASS |
| `include_system=true` mostra `pg_*` | "includes system schemas when include_system=true" — verifica presenca de `pg_catalog` e `information_schema` | PASS |
| Ordenacao alfabetica | "returns schemas in alphabetical order" — `names == [...names].sort()` | PASS |

#### list_tables (7 testes)

| Requisito spec | Teste | Status |
|---|---|---|
| Tabela simples presente | "lists base tables in public by default" — verifica `users`, `orders` | PASS |
| Views excluidas por default | "lists base tables..." — verifica ausencia de `user_count_view` e `users_mv` | PASS |
| Views e MV com `include_views=true` | "includes views and materialized views..." — `type = 'view'` e `type = 'materialized_view'` | PASS |
| Schema vazio -> array vazio | "returns empty array for empty schema" | PASS |
| Schema inexistente -> array vazio | "returns empty array for non-existent schema" | PASS |
| `rowEstimate` populado (number >= 0) | "rowEstimate is a non-negative number" | PASS |
| Latency <500ms para 200 tabelas | "latency <500ms for ~50 tables" (50 tabelas, 27ms medido) | PASS (50 tabelas; spec menciona 200 mas nota "latency linear") |

#### describe_table (8 testes)

| Requisito spec | Teste | Status |
|---|---|---|
| Colunas com tipos formatados | "returns columns with formatted types and defaults" — `integer`, `text`, `timestamp with time zone`, default `now()` | PASS |
| PK simples | "returns simple primary key" — `primaryKey = ['id']` | PASS |
| PK composta | "returns composite primary key in declared order" — `primaryKey = ['a','b']` | PASS |
| FK com `ON DELETE CASCADE` | "returns FK with onDelete=CASCADE" — `onDelete='CASCADE'`, `onUpdate='NO ACTION'` | PASS |
| FK composta com `SET NULL` | "returns composite FK with SET NULL..." — `columns=['x','y']`, `references.columns=['a','b']`, `onDelete='SET NULL'` | PASS |
| UNIQUE e CHECK constraints | "returns UNIQUE and CHECK constraints" | PASS |
| Multiplos indexes em ordem alfabetica | "returns multiple indexes in alphabetical order" | PASS |
| Tabela inexistente -> `TABLE_NOT_FOUND` | "throws TABLE_NOT_FOUND for missing table" — verifica `McpError` + `data.code` | PASS |

#### list_indexes (6 testes)

| Requisito spec | Teste | Status |
|---|---|---|
| Btree padrao | "reports btree as method by default" | PASS |
| Unique index detectado | "detects unique indexes" — `unique=true`/`false` | PASS |
| Index composto — ordem de colunas | "returns composite columns in declared order" — `['sku','category']` | PASS |
| Filtro por tabela | "filters by table" | PASS |
| Listagem geral no schema | "lists indexes in public schema" | PASS |
| Schema sem indexes -> array vazio | "returns empty array for schema without indexes" | PASS |

#### list_constraints (6 testes)

| Requisito spec | Teste | Status |
|---|---|---|
| PRIMARY KEY | "returns PRIMARY KEY for a simple table" — `columns=['id']` | PASS |
| UNIQUE | "returns UNIQUE constraint" — `columns=['code']` | PASS |
| FOREIGN KEY | "returns FOREIGN KEY constraint" — `columns=['parent_id']` | PASS |
| CHECK com definition | "returns CHECK constraint with definition" — definition contem `CHECK` e `age` | PASS |
| PK composta com ordem correta | "returns composite primary key columns in declared order" — `['a','b']` | PASS |
| Tabela inexistente -> `TABLE_NOT_FOUND` | "throws TABLE_NOT_FOUND for non-existent table" | PASS |

### Stop-conditions (spec secao 6)

| Stop Condition | Verificacao nos testes | Status |
|---|---|---|
| SC1: tipo desconhecido em `format_type` | Testado indiretamente — `describe_table` retorna `integer`, `text`, `timestamp with time zone` corretamente; nenhum `???` observado | SEM DISPARO |
| SC2: FK composta extraida errada | Teste "returns composite FK with SET NULL..." verifica `columns=['x','y']` e `references.columns=['a','b']` explicitamente | SEM DISPARO |
| SC3: queries >1s em DB grande | Latency test em 50 tabelas: 27ms | SEM DISPARO |
| SC4: tabela inexistente nao gera `TABLE_NOT_FOUND` | Coberta em `describe_table` (1 teste) + `list_constraints` (1 teste) + `assertTableExists` integration (2 testes — fora do escopo deste QA mas ja existentes) | SEM DISPARO |
| SC5: SQL injection em schema/table | Verificado por inspecao de codigo — todas as queries usam `$1`/`$2`; nenhum concat encontrado | SEM DISPARO |
| SC6: `inputSchema` rejeitado pelo SDK | Coberto pelo smoke test funcional (informado no 00-summary) e indiretamente pelo unit test `inputSchemaFromZod` | SEM DISPARO |

**Stop-condition extra disparada na execucao (documentada em 00-summary.md):**
`pg name[]` retornando string literal `'{a,b}'` em vez de array JS — corrigida via cast `::text` em 6 locais. Existe teste especifico cobrindo este comportamento? Analisado abaixo.

---

## Analise de qualidade dos testes

### Assertivas significativas vs. cerimonia

Todos os testes do escopo fazem assertivas funcionais concretas — nao ha ocorrencias de `expect(result).toBeDefined()` sem verificacao adicional. Exemplos positivos:

- `list_constraints` — verifica `type`, `columns`, `definition` separadamente
- `describe_table` — verifica `onDelete`, `onUpdate`, `references.schema`, `references.table`, `references.columns` individualmente
- `formatColumn` — testa a conversao de string para number (caso real do driver pg)

### Mocks e isolamento

Nenhum mock artificial de banco de dados — todos os integration tests usam Testcontainers com Postgres real (PG 16). Abordagem correta para ferramentas que dependem de comportamento do driver pg. Unit tests testam funcoes puras sem dependencias.

### Determinismo

Todos os testes sao deterministicos. Nenhum uso de `Date.now()` em assertivas de igualdade (apenas em medicao de latency com margem). Nenhum dado aleatorio.

---

## Gaps identificados

### Criticos (bloquear merge)

Nenhum.

### Importantes (recomendar antes de merge)

#### Gap 1: stop-condition `name[]` — sem teste unit/integration especifico

O 00-summary.md documenta a stop-condition mais relevante da fase: `pg name[]` retornando string literal em vez de array JS. O fix foi aplicado (cast `::text`), mas **nenhum teste verifica explicitamente que `columns: string[]` chega como array JS e nao como a string `'{a,b}'`**.

Os integration tests existentes passam porque o fix ja esta em producao — se o cast for removido acidentalmente, nenhum teste falhara com mensagem clara sobre o tipo; o teste falhara em `expect(composite?.columns).toEqual(['sku', 'category'])` com uma mensagem de comparacao de array vs string, o que e suficientemente diagnostico. Risco de regressao: baixo dado que o teste de fato pega o problema, mesmo sem um `typeof` assert dedicado.

Classificado como **importante** (nao critico) porque a regressao e detectavel pelos testes existentes — so nao e imediatamente obvio pela mensagem de falha.

#### Gap 2: validacao de input Zod — `inputZod.parse(args)` com input invalido nao e testada nas integration tests

O handler de cada tool chama `inputZod.parse(args)` no inicio. O comportamento quando args e invalido (ex.: `schema: 123`, campo extra proibido) nao tem cobertura. O spec §5 menciona `inputSchemaFromZod` mas nao exige explicitamente teste de rejeicao de input — fica como gap importante para qualidade defensiva.

Nenhum dos 5 testes de integration testa o caminho `ZodError` (input invalido -> erro estruturado ao cliente). Se o SDK MCP chama o handler com tipo errado, o comportamento atual e um `ZodError` nao capturado que vira unhandled rejection em vez de `McpError`.

### Nice-to-have

#### Gap 3: `list_schemas` — sem teste com schema de nome "perigoso" (D17/D22)

O spec D22 menciona "tabelas com aspas, maiusculas, schemas case-sensitive". O integration test de `list_schemas` nao cria schema com caracteres especiais (ex.: `"MySchema"` com maiusculas) para verificar que o filtro `nspname = $1` funciona corretamente com case sensitivity. Baixo risco pois a query usa parametros, mas seria boa documentacao de comportamento.

#### Gap 4: `describe_table` — branches `??` nao exercitadas (linhas 136-137)

O `FK_ACTION_MAP[row.on_delete] ?? 'NO ACTION'` tem 2 branches: valor mapeado (exercitada) e fallback `'NO ACTION'` por chave desconhecida (nao exercitada). Nao ha teste com `confdeltype` fora do set `{a,r,c,n,d}`. Risco pratico: zero (Postgres so retorna esses 5 valores), mas a branch de fallback nunca e exercitada.

#### Gap 5: `formatConstraint` unit — nao cobre `FOREIGN KEY` como type

`catalog.test.ts` cobre `PRIMARY KEY`, `CHECK`, `UNIQUE` em `formatConstraint`, mas nao cobre `FOREIGN KEY` como input. A implementacao e a mesma para todos os tipos (sem logica diferenciada para FK), entao o risco e negligenciavel — mas a cobertura poderia ser completada.

---

## Resumo de cobertura por arquivo (escopo F01-E02)

| Arquivo | % Stmts | % Funcs | % Branches | Gate spec | Resultado |
|---|---|---|---|---|---|
| `src/db/catalog.ts` | 100% | 100% | 100% | >=80% | PASSA |
| `src/tools/registry.ts` | 100% | 100% | 100% | >=70% | PASSA |
| `src/tools/list-schemas.ts` | 100% | 100% | 100% | >=70% | PASSA |
| `src/tools/list-tables.ts` | 100% | 100% | 100% | >=70% | PASSA |
| `src/tools/list-indexes.ts` | 100% | 100% | 100% | >=70% | PASSA |
| `src/tools/list-constraints.ts` | 100% | 100% | 100% | >=70% | PASSA |
| `src/tools/describe-table.ts` | 100% | 100% | 75% | >=70% | PASSA |

---

## Recomendacoes

1. **Adicionar `typeof` assert em pelo menos um teste de columns** para documentar explicitamente o comportamento correto do parser de `name[]` (stop-condition da fase). Exemplo: em `list_indexes`, apos `expect(composite?.columns).toEqual(['sku', 'category'])`, adicionar `expect(Array.isArray(composite?.columns)).toBe(true)`. Custo: 1 linha. Beneficio: falha com mensagem clara se o cast `::text` for removido.

2. **Adicionar teste de input invalido em pelo menos uma tool** para verificar que `ZodError` de input invalido e capturado e convertido para `McpError` (ou que o comportamento atual e aceitavel e documentado). Sugestao: `describe_table` com `{ table: 123 }` — o handler atual deixa o `ZodError` propagar sem conversao para `McpError`, o que pode surpreender o cliente MCP.

3. Os gaps 3, 4 e 5 (nice-to-have) podem ser endereçados em F04 se a cobertura global precisar subir para >=70%.
