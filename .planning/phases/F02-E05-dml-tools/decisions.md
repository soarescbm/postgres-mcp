# decisions.md — F02-E05 DML Tools

> Herda D01-D48 (F01 + F02-E04). Aqui novas D49-D58 especificas a F02-E05.

## D49 — Estrutura: 3 tools + helper compartilhado `dml-sql.ts`
- **Opcoes:**
  - (a) cada tool monta SQL inline
  - (b) SQL builders centralizados em `src/db/dml-sql.ts`
  - (c) classe abstrata `DmlTool`
- **Escolha:** (b) — `buildInsertSql/buildUpdateSql/buildDeleteSql` + helper interno `buildWhereClause` em arquivo unico
- **Justificativa:** DRY entre 3 tools (todos usam where, set escaping, params numbering); habilita unit tests puros (sem container); pattern reusavel em F03 com `ddl-sql.ts`
- **Trade-off:** +1 arquivo; ganho em testability e revisao centralizada
- **Reversivel:** sim

## D50 — `where` object: igualdade simples + null como `IS NULL`
- **Opcoes:**
  - (a) so igualdade `{ col: val }`
  - (b) operadores explicitos `{ col: { op: 'gt', val: 5 } }`
  - (c) raw SQL string
- **Escolha:** (a) com null → `IS NULL`. `{ id: 1, deleted_at: null }` vira `"id" = $1 AND "deleted_at" IS NULL`
- **Justificativa:** roadmap diz "dict de igualdade simples"; cobre US-05 sem expor superficie de injection; queries complexas saem por `run_select` (read)
- **Trade-off:** sem `IN`/`>`/`<`/`LIKE`/`BETWEEN`. Migrar para DSL futura sera breaking change para callers que dependerem dela
- **Reversivel:** sim, mas API change

## D51 — `values`/`set` sem precheck de coluna
- **Opcoes:**
  - (a) consultar catalog (via `findRequiredColumns` ou query nova) antes de montar SQL
  - (b) deixar Postgres rejeitar com `42703` (`COLUMN_NOT_FOUND` via `wrapDbError`)
- **Escolha:** (b)
- **Justificativa:** `wrapDbError` ja mapeia `42703 → COLUMN_NOT_FOUND` com mensagem clara; evita query extra por chamada; preview com EXPLAIN ja captura o erro antes de execute real
- **Trade-off:** mensagem so chega apos chamada ao Postgres (vs upfront)
- **Reversivel:** sim — adicionar validate-upfront e backwards-compatible

## D52 — `insert_row` preview com warnings de NOT NULL sem default
- **Opcoes:**
  - (a) sem warning (so erro execute)
  - (b) consultar catalog e avisar via `warnings: string[]`
  - (c) bloquear (reject preview)
- **Escolha:** (b) — novo helper `findRequiredColumns(oid)` em `src/db/catalog.ts` retorna `[{ name, hasDefault }]`. Preview compara com `Object.keys(values)` e adiciona warning para cada coluna missing
- **Justificativa:** preview deve ser informativo (D40 — preview e read-only por construcao); usuario/AI decide se prossegue
- **Trade-off:** +1 query catalog em preview de insert
- **Reversivel:** sim

## D53 — `delete_rows` preview com warnings de FKs apontando para a tabela
- **Opcoes:**
  - (a) sem warning
  - (b) listar FKs simples via `listAffectedDependencies`
  - (c) detalhar `confdeltype` (CASCADE/SET NULL/RESTRICT) por FK
- **Escolha:** (b) — preview chama `listAffectedDependencies(schema, table)` (helper de E04); cada FK vira warning `"Other table references this: <schema>.<table> via <constraint_name>"`
- **Justificativa:** estado real do delete depende de `confdeltype` de cada FK; detalhar tudo polui preview; caller pode chamar `describe_table` para descobrir cascade behavior; spec da feature diz "cascade visivel no preview" — sinalizar existencia ja cobre
- **Trade-off:** caller precisa consulta extra para detalhe de cascade
- **Reversivel:** sim — F04 hardening pode incrementar com `confdeltype`

## D54 — `update_rows` sem FK warnings em v1
- **Escolha:** v1 nao avisa sobre FK em update
- **Justificativa:** update so quebra FK se `set` muda coluna referenciada por outra tabela — analise complexa requer match coluna-coluna entre set keys e FK targets
- **Trade-off:** menos info no preview de update
- **Reversivel:** sim — extensao em F04 ou F02-E05.1

## D55 — `RETURNING` apenas em `insert_row`
- **Opcoes:**
  - (a) so insert (segue roadmap FT13)
  - (b) opcional em todas (insert/update/delete)
- **Escolha:** (a). `insert_row.returning: string[]` default `["*"]`. Update/delete retornam so `affectedRows`
- **Justificativa:** roadmap FT14/FT15 nao listam `returning`; manter superficie minima; insert tem caso de uso obvio (recuperar id gerado), update/delete sao menos comuns
- **Trade-off:** caller que quer "qual id foi atualizado" precisa fazer `run_select` apos
- **Reversivel:** sim — adicionar `returning` em update/delete e backwards-compatible

## D56 — Validacao Zod com `.strict()` + refines defensivos
- **Escolha:**
  - `confirm: z.boolean()` em todas (sem `z.coerce`) — preserva pre-condicao do framework (D-MED4 de E04)
  - `where: z.record(z.unknown()).refine(o => Object.keys(o).length > 0, 'where must not be empty')` em update/delete
  - `set: z.record(...).refine(empty, 'set must not be empty')` em update
  - `values` em insert SEM refine de empty — empty values e valido (`DEFAULT VALUES`)
  - `.strict()` em todas — rejeita campos extras
- **Justificativa:** Zod e a unica linha de defesa runtime; refines protegem contra updates massivos (R-01 do PRD); `.strict()` evita typos silenciosos
- **Reversivel:** sim

## D57 — `MISSING_WHERE` e `MISSING_SET` como `McpError` no tool (nao em `wrapDbError`)
- **Opcoes:**
  - (a) adicionar codigos a `wrapDbError` (mapping pg)
  - (b) Zod refine lanca direto, sem `wrapDbError`
- **Escolha:** (b) — refines do Zod produzem `ZodError`; catch global em `server.ts` (de F01-E02) converte para `McpError(InvalidParams, ..., { code: 'INVALID_INPUT' })`. **Mas** para que o cliente identifique especificamente o caso, **adicionar code semantico explicito**:
  ```ts
  // dentro do handler, ANTES de Zod parse
  const refined = inputZod.safeParse(args);
  if (!refined.success) {
    // ZodError com mensagem 'where must not be empty' → re-throw como MISSING_WHERE explicito
    // ou deixar virar INVALID_INPUT pelo catch global — escolha:
  }
  ```
- **Decisao final:** deixar Zod refine produzir `ZodError`. O catch global em `server.ts` converte para `McpError(InvalidParams, "Invalid input for update_rows: where: where must not be empty", { code: 'INVALID_INPUT' })`. Caller deduz pela mensagem. **Trade-off aceitavel:** sem code semantico dedicado, mas reuso 100% do path existente (ZodError → INVALID_INPUT) sem duplicar codigo
- **Reversivel:** sim — se a deducao por mensagem se mostrar fragil, lancar `McpError(InvalidParams, ..., { code: 'MISSING_WHERE' })` antes do Zod parse e trivial

## D58 — Estrutura de testes: integration por tool + unit do builder
- **Escolha:**
  - **Unit:** `tests/unit/dml-sql.test.ts` — minimo 20 casos testando os 3 builders + `buildWhereClause` em isolamento (sem container)
  - **Integration por tool:**
    - `insert-row.test.ts` (7+): happy path, RETURNING, DEFAULT VALUES, NOT NULL warning, FK violation, tabela inexistente, **preview nao muta** (count idempotente)
    - `update-rows.test.ts` (6+): update 1, update N, where vazio, set vazio, FK violation, **preview nao muta**
    - `delete-rows.test.ts` (7+): delete 1, delete N, where vazio, FK warnings preview, FK violation execute, CASCADE visivel, **preview nao muta**
  - **Smoke:** estender `server.test.ts` para esperar 9 tools (era 6)
- **Justificativa:** invariante geral (preview NUNCA muta) ja foi provada exaustivamente em E04 com 6 testes E2E; replicar tudo em E05 e redundante. Cada tool tem **1 test defense-in-depth** (count idempotente em preview) suficiente para detectar regressao.
- **Trade-off:** menos repeticao que F02-E04 P02; aceitavel — E04 e o gate da invariante
- **Reversivel:** sim — pode-se adicionar mais casos sem breaking change

---

## Alternativas descartadas

| Alternativa | Por que descartada |
|---|---|
| Where-DSL com operadores ($gt, $in, $like) | Escopo v1.x; roadmap explicit "igualdade simples"; superficie de injection maior |
| RETURNING em update/delete | Roadmap nao lista; manter superficie minima ate haver demanda |
| Bulk insert (array de values) | Roadmap FT13 fala em "uma row"; multi-row e extensao futura |
| Class-based DmlTool com heranca | Function + closures e idiomatico em TS moderno; F01-E02 e F02-E04 ja usam factory `defineTool` |
| Validate columns upfront via catalog | Latencia extra por chamada; `wrapDbError` ja mapeia `42703` |
| Transacao implicita em update_rows / delete_rows | Statements unitarios sao atomicos (D41 herdada de E04); BEGIN/COMMIT desnecessario |
| `MISSING_WHERE` como code semantico dedicado em data.code | Zod refine → catch global ja produz `INVALID_INPUT` com mensagem clara; menos duplicacao |

## Decisoes deferidas (para F02-E05.1 ou F04)

- `confdeltype`-aware FK warnings em `delete_rows` (RESTRICT vs CASCADE vs SET NULL)
- `update_rows` warnings quando `set` muda coluna referenciada por FK em outra tabela
- Where-DSL com operadores avancados (`$gt/$lt/$in/$like`)
- Bulk insert (array de values) em `insert_row`
- `RETURNING` em `update_rows` e `delete_rows`
- Stress test de update massivo (1M rows; spec menciona "performance")

## Riscos abertos

- **`findRequiredColumns` pode ser slow em DBs grandes** — query `pg_attribute` LEFT JOIN `pg_attrdef` filtrada por `attrelid`. Indices internos do Postgres cobrem; risco baixo
- **Warning de NOT NULL pode ser false positive** — coluna com default complexo (e.g., trigger before insert) parece "sem default" pelo `pg_attrdef`. Documentar em description da tool
- **`isolation` em integration tests** — 3 tools mutando `public.t` em paralelo via Testcontainers pode causar flakiness. Mitigacao: `--no-file-parallelism` (ja default no script `test:integration`) + cada test file cria sua propria tabela
