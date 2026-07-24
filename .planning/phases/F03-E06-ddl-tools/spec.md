# spec.md — F03-E06 DDL Tools

**Phase slug:** `F03-E06-ddl-tools`
**Foco:** 5 tools MCP de DDL (`create_table`, `alter_table`, `drop_table`, `create_index`, `drop_index`) com dry-run obrigatorio
**Features cobertas:** FT16, FT17, FT18, FT19, FT20
**Entrada:** F02 completo (E04 framework + E05 DML tools); 9 tools registradas, framework `withDryRun` + `dml-sql.ts` validados
**Saida esperada:** 14 tools registradas em `src/tools/index.ts` (conclui PRD MUST v1); helper `src/db/ddl-sql.ts` com 5 builders; novo `findDependentViews` em `catalog.ts`; cada tool com integration tests provando contrato dry-run

---

## 1. Persona

Engenheiro TypeScript senior + DBA Postgres com proficiencia em:
- DDL Postgres (CREATE/ALTER/DROP TABLE/INDEX) — sintaxe canonica, ordem de constraints inline, ON DELETE actions
- `pg_depend` + `pg_rewrite` para descobrir views e materialized views dependentes de uma tabela
- Regex defensivo para validacao de identificadores e tipos (sem parser SQL completo)
- Zod `discriminatedUnion` para input de tipos discriminados (alter_table 5 actions)
- Pattern de F02-E04/E05 — `withDryRun({ build, preview, execute })` + `escapeIdent` + `assertTableExists`

Skills ativas: nenhuma adicional alem do que ja esta em `.planning/context/` e CLAUDE.md.

---

## 2. Objective

Entregar **5 tools MCP de DDL** consumindo o framework F02-E04 + pattern `dml-sql.ts`, em entregaveis verificaveis:

1. `create_table({ name, schema?, columns[], if_not_exists?, confirm })` cria tabela com colunas tipadas, PK/FK/UNIQUE inline, com validacao de tipos via regex defensiva.
2. `alter_table({ table, schema?, action, confirm })` aplica uma de 5 acoes discriminadas (`add_column`/`drop_column`/`rename_column`/`set_default`/`set_nullable`). `drop_column` com `cascade=true` lista FKs afetadas em preview.
3. `drop_table({ table, schema?, cascade?, if_exists?, confirm })` remove tabela; preview lista FKs e views/MVs dependentes. Sem `cascade`, warning se ha dependencias.
4. `create_index({ table, schema?, columns[], unique?, name?, method?, confirm })` cria indice; auto-nomeia se `name` ausente; suporta btree (default) com hooks para gin/gist em v1.x.
5. `drop_index({ name, schema?, if_exists?, confirm })` remove indice; warning em preview se indice e PK ou UNIQUE constraint (Postgres rejeita drop direto).

Helper `src/db/ddl-sql.ts` exporta `buildCreateTable`, `buildAlterTable`, `buildDropTable`, `buildCreateIndex`, `buildDropIndex` testados em unit (>=35 casos).

---

## 3. Inputs

### Entidades novas
| Nome | Local | Responsabilidade |
|---|---|---|
| `buildCreateTable` | `src/db/ddl-sql.ts` (new) | Constroi `CREATE TABLE [IF NOT EXISTS] ...` com columns inline (tipo validado), PK/FK/UNIQUE constraints, e composite PK em clausula separada quando >1 coluna |
| `buildAlterTable` | `src/db/ddl-sql.ts` | Dispatcher por `action.type` para 5 sub-builders internos. Retorna `{ sql, params }` (params apenas para `set_default` com valor opcional) |
| `buildDropTable` | `src/db/ddl-sql.ts` | `DROP TABLE [IF EXISTS] schema.table [CASCADE]` |
| `buildCreateIndex` | `src/db/ddl-sql.ts` | `CREATE [UNIQUE] INDEX [name] ON schema.table [USING method] (col1, col2, ...)`. Auto-nomeia se `name` undefined |
| `buildDropIndex` | `src/db/ddl-sql.ts` | `DROP INDEX [IF EXISTS] schema.name` |
| `validateColumnType` | `src/db/ddl-sql.ts` (helper interno) | Regex defensivo para tipos; throw se invalido |
| `validateOnDelete` | `src/db/ddl-sql.ts` (helper interno) | Whitelist `CASCADE|SET NULL|SET DEFAULT|RESTRICT|NO ACTION` |
| `findDependentViews` | `src/db/catalog.ts` (extend) | `(oid) => Promise<Array<{ schema, name, kind: 'view'\|'materialized_view' }>>` — query `pg_depend` JOIN `pg_rewrite` JOIN `pg_class` |
| `findIndexDetails` | `src/db/catalog.ts` (extend) | `(schema, indexName) => Promise<{ indrelid, indisprimary, indisunique } \| null>` — para `drop_index` safety check |
| `tool` (5x) | `src/tools/{create-table,alter-table,drop-table,create-index,drop-index}.ts` (new) | Orchestration: Zod parse → `assertTableExists` (quando aplicavel) → `withDryRun` |

### Input schemas (Zod)

**`create_table`:**
```ts
const columnZod = z.object({
  name: z.string().min(1),
  type: z.string().min(1),
  nullable: z.boolean().optional(),
  default: z.string().optional(),
  primary_key: z.boolean().optional(),
  unique: z.boolean().optional(),
  references: z.object({
    table: z.string(),
    column: z.string(),
    on_delete: z.enum(['CASCADE', 'SET NULL', 'SET DEFAULT', 'RESTRICT', 'NO ACTION']).optional(),
    schema: z.string().optional(),
  }).optional(),
}).strict();

z.object({
  name: z.string().min(1),
  schema: z.string().default('public'),
  columns: z.array(columnZod).min(1),
  if_not_exists: z.boolean().default(false),
  confirm: z.boolean().default(false),
}).strict()
```

**`alter_table`** (discriminated union):
```ts
const actionZod = z.discriminatedUnion('type', [
  z.object({ type: z.literal('add_column'), column: z.string(), data_type: z.string(),
             nullable: z.boolean().optional(), default: z.string().optional() }).strict(),
  z.object({ type: z.literal('drop_column'), column: z.string(),
             cascade: z.boolean().default(false) }).strict(),
  z.object({ type: z.literal('rename_column'), from: z.string(), to: z.string() }).strict(),
  z.object({ type: z.literal('set_default'), column: z.string(),
             default: z.string().optional() /* undefined = DROP DEFAULT */ }).strict(),
  z.object({ type: z.literal('set_nullable'), column: z.string(), nullable: z.boolean() }).strict(),
]);

z.object({
  table: z.string().min(1),
  schema: z.string().default('public'),
  action: actionZod,
  confirm: z.boolean().default(false),
}).strict()
```

**`drop_table`:**
```ts
z.object({
  table: z.string().min(1),
  schema: z.string().default('public'),
  cascade: z.boolean().default(false),
  if_exists: z.boolean().default(false),
  confirm: z.boolean().default(false),
}).strict()
```

**`create_index`:**
```ts
z.object({
  table: z.string().min(1),
  schema: z.string().default('public'),
  columns: z.array(z.string().min(1)).min(1),
  unique: z.boolean().default(false),
  name: z.string().min(1).optional(),
  method: z.enum(['btree']).default('btree'),  // v1: so btree
  confirm: z.boolean().default(false),
}).strict()
```

**`drop_index`:**
```ts
z.object({
  name: z.string().min(1),
  schema: z.string().default('public'),
  if_exists: z.boolean().default(false),
  confirm: z.boolean().default(false),
}).strict()
```

### Regras invariantes

- **Identifiers via `escapeIdent`** em todos os caminhos (schema, table, column, index name, FK target)
- **Type strings validados por regex** antes de interpolar: `/^[a-zA-Z][a-zA-Z0-9_ ]*(\(\s*\d+(\s*,\s*\d+)?\s*\))?(\s*\[\])?$/`. Rejeita `;`, `--`, espacos extras, brackets aninhados, qualquer char fora do conjunto permitido.
- **`default` strings sao raw** — NAO sanitizadas. JSDoc explicito (analogo a D HIGH de F02-E04 `where`). Caller monta valores seguros (`'static'`, `42`, `now()`, etc.).
- **`on_delete` por enum Zod** — impossivel passar valor invalido pelo runtime
- **`confirm: z.boolean()`** puro em todas as 5 tools (pre-condicao framework F02-E04)
- **`assertTableExists`** antes de build em `alter_table`/`drop_table`/`create_index` (404 cedo). `create_table` nao precisa (cria a tabela). `drop_index` usa `findIndexDetails` para mesmo efeito (404 se indice nao existe E `if_exists=false`).
- **Auto-name de index** quando `name` undefined: `idx_<table>_<col1>_<col2>...`, sanitizado via regex `/[^a-zA-Z0-9_]/g → '_'`, truncado a 63 chars (limite Postgres).
- **`drop_index` PK warning** — preview consulta `pg_index.indisprimary/indisunique`; se true, adiciona warning. Execute deixa Postgres rejeitar (`2BP01`).
- **`drop_table` dependencies** — preview chama `listAffectedDependencies` (FKs) + `findDependentViews` (views/MVs). Warning quando `cascade=false` E ha dependencias.

### Output (preview — exemplo `drop_table` com dependencias)
```json
{
  "mode": "preview",
  "sql": "DROP TABLE IF EXISTS \"public\".\"parents\"",
  "estimatedRows": 0,
  "warnings": [
    "FK from public.children via children_parent_id_fkey",
    "View public.parent_summary depends on this table",
    "DROP will fail without cascade=true due to existing dependencies"
  ]
}
```

### Output (executed — exemplo `create_table`)
```json
{
  "mode": "executed",
  "sql": "CREATE TABLE \"public\".\"users\" (\"id\" serial PRIMARY KEY, \"name\" text NOT NULL)",
  "affectedRows": 0,
  "durationMs": 12
}
```

---

## 4. Output Format

### Estrutura adicionada
```
src/
├── db/
│   ├── catalog.ts        # EXTEND: + findDependentViews(oid), + findIndexDetails(schema, name)
│   └── ddl-sql.ts        # NEW: 5 builders + validateColumnType + validateOnDelete
└── tools/
    ├── index.ts          # MODIFY: registrar 5 tools novas (9 -> 14)
    ├── create-table.ts   # NEW
    ├── alter-table.ts    # NEW
    ├── drop-table.ts     # NEW
    ├── create-index.ts   # NEW
    └── drop-index.ts     # NEW

tests/
├── unit/
│   └── ddl-sql.test.ts                       # NEW: >=35 casos
└── integration/
    ├── server.test.ts                        # MODIFY: tools/list espera 14 tools
    └── tools/
        ├── create-table.test.ts              # NEW (>=6)
        ├── alter-table.test.ts               # NEW (>=8)
        ├── drop-table.test.ts                # NEW (>=6)
        ├── create-index.test.ts              # NEW (>=5)
        └── drop-index.test.ts                # NEW (>=4)
```

### Convencoes
- Output preview/executed segue exatamente `DryRunResult<T>` exportado de `src/db/dry-run.ts`
- DDL gerado em uma linha (sem indent extra) para legibilidade em logs
- Tools usam `defineTool` + `inputSchemaFromZod` (padrao F01-E02)
- snake_case nas chaves de input (convencao MCP): `if_not_exists`, `on_delete`, `data_type`, `set_default`, etc.

---

## 5. Quality Criteria

### Build & lint
- [ ] `npm run typecheck` zero erros
- [ ] `npm run lint` zero warnings

### Unit tests
- [ ] `tests/unit/ddl-sql.test.ts` — minimo 35 casos:
  - **`buildCreateTable`** (10+): single col, multiple cols, PK inline, PK composta, FK simples, FK com on_delete, NOT NULL, DEFAULT raw, UNIQUE inline, IF NOT EXISTS, schema escaping
  - **`buildAlterTable`** (10+): 5 actions × ≥2 variants (cascade, default opcional, etc.)
  - **`buildDropTable`** (3+): simples, cascade, if_exists
  - **`buildCreateIndex`** (6+): simples, unique, composto, custom name, auto-name (`idx_<table>_<col>`), nome > 63 chars truncado
  - **`buildDropIndex`** (2+): simples, if_exists
  - **`validateColumnType`** (4+): tipos validos (text, varchar(255), numeric(10,2), text[], timestamp with time zone); tipos invalidos rejeitados (`text;DROP`, `--comment`)

### Integration tests (Postgres real via Testcontainers)
- [ ] `tests/integration/tools/create-table.test.ts` (≥6): tabela simples, PK composta, FK CASCADE, IF NOT EXISTS (no-op em re-create), tipos comuns (text+integer+numeric+timestamptz+jsonb+boolean), **preview NAO cria** (defense-in-depth)
- [ ] `tests/integration/tools/alter-table.test.ts` (≥8): add_column simples, add_column com default, drop_column, drop_column CASCADE (lista FKs em preview), rename_column, set_default, set_nullable, **preview NAO altera**
- [ ] `tests/integration/tools/drop-table.test.ts` (≥6): drop simples, drop com FK + cascade, drop com FK sem cascade → CONSTRAINT_VIOLATION, drop com view dependente (preview lista view), if_exists no-op, **preview NAO remove**
- [ ] `tests/integration/tools/create-index.test.ts` (≥5): index simples btree, unique, composto, custom name preservado, auto-name `idx_t_c1_c2`, **preview NAO cria**
- [ ] `tests/integration/tools/drop-index.test.ts` (≥4): drop normal, if_exists no-op, drop em PK → warning em preview + erro em execute (`2BP01`), **preview NAO remove**

### Smoke MCP estendido
- [ ] `tests/integration/server.test.ts` — `tools/list` retorna **14 tools** (era 9). Lista em ordem alfabetica:
  `alter_table, create_index, create_table, delete_rows, describe_table, drop_index, drop_table, insert_row, list_constraints, list_indexes, list_schemas, list_tables, run_select, update_rows`

### Cobertura
- [ ] `src/db/ddl-sql.ts` >= 90% (>30 statements; permitir 1-2 branches non-trivial uncovered)
- [ ] `src/tools/{create,alter,drop}-{table,index}.ts` >= 80%
- [ ] `src/db/catalog.ts` >= 95% (com adicoes `findDependentViews`/`findIndexDetails`)
- [ ] Cobertura global >= 78% (manter — adicionar ~150 statements e ~50 tests, equilibra)

---

## 6. Stop Conditions (minimo 5)

1. **Type injection via regex bypass** — qualquer test unit em `validateColumnType` com payload `text; DROP TABLE--` ou similar que passe → STOP. Regex falhou.
2. **Identifier injection via schema/table/column** — heranca D45 — qualquer test que prove leak de `"` ou `\0` quebra. Parar.
3. **Preview cria/altera/remove DDL real** — defense-in-depth por tool. Falha = preview-muta = parar imediato.
4. **`drop_table` sem cascade nao mostra warning** quando ha dependencies → caller cai em erro Postgres sem aviso. UX degradada. Parar e revisar `findDependentViews` + `listAffectedDependencies` merging.
5. **`alter_table` discriminated union aceita action invalida** — Zod refuse de discriminar correctly. Parar e revisar schema.
6. **Cobertura `ddl-sql.ts` < 85%** — modulo critico de seguranca; baixa tolerancia. Stop e ampliar.
7. **`create_table` ignora ordem de columns** — Postgres respeita ordem; se builder reordenar (e.g., move PK para o fim sem necessidade), o test falha.

---

## 7. Prohibitions

### Especificas a F03-E06
- ❌ Interpolar `type` ou `default` sem validar — todas as type strings passam por `validateColumnType` (regex); defaults documentados como raw (D61)
- ❌ Aceitar `on_delete` fora da whitelist Zod (D62)
- ❌ Concatenar key de coluna em SQL sem `escapeIdent` (D45 herdada)
- ❌ Multi-action `alter_table` (1 acao por chamada — v1)
- ❌ Methods de indice alem de `btree` em v1 (`z.enum(['btree'])` Zod-enforced)
- ❌ Constraints CHECK em `create_table.columns` (so PK/UNIQUE/FK em v1)
- ❌ Compor SQL com >1 statement (sem `BEGIN; CREATE; ALTER; COMMIT` — atomic per statement, D41 herdada)
- ❌ Tentar manipular tabelas system (`pg_*`, `information_schema`) — Postgres ja rejeita, mas adicionar pre-check seria nice-to-have v1.x
- ❌ `RETURNING` em DDL (Postgres nao suporta em DDL alem de DML)

### Globais (heranca)
- ❌ `console.log` runtime, default exports, `as any` sem `// reason:`, vazar `DATABASE_URL`
- ❌ Abrir transacao implicita em tools (D41 herdada de F02-E04)

---

## 8. Definition of Done

```bash
npm ci
npm run typecheck                          # zero
npm run lint                               # zero
npm run build                              # dist/ gerado

npm run test:unit -- --run                 # verde, +35 casos em ddl-sql.test.ts

PG_VERSION=16 npm run test:integration -- --run --no-file-parallelism
# inclui:
#   create-table.test.ts (6+)
#   alter-table.test.ts (8+)
#   drop-table.test.ts (6+)
#   create-index.test.ts (5+)
#   drop-index.test.ts (4+)
#   server.test.ts smoke estendido (14 tools)

npm run test:coverage                      # global >=78%; ddl-sql >=90%; tools/*.ts >=80%
```

### Verificacao funcional end-to-end (smoke manual)
1. `node dist/index.js` aceita `tools/list` retornando 14 tools em ordem alfabetica
2. `tools/call create_table { name:'t1', columns:[{name:'id',type:'serial',primary_key:true},{name:'name',type:'text'}], confirm:false }` → preview com DDL renderizado
3. Mesmo call com `confirm:true` → executado; `tools/call describe_table { table:'t1' }` confirma criacao
4. `tools/call alter_table { table:'t1', action:{type:'add_column',column:'created_at',data_type:'timestamptz',default:'now()'}, confirm:true }` → executado; describe confirma coluna nova
5. `tools/call drop_index { name:'t1_pkey', confirm:false }` → preview com warning de PK
6. `tools/call drop_table { table:'t1', cascade:true, confirm:true }` → executado; describe retorna TABLE_NOT_FOUND

### Definition of test real (heranca de D46)
- Cada DDL tool tem **1 integration test de preview-NAO-muta**:
  - `create_table`: COUNT em `pg_class` antes/depois (com schema/name filtrado) — `count_after === count_before`
  - `alter_table`: snapshot de `describe_table` antes/depois — identico
  - `drop_table`: COUNT em `pg_class` — `count_after === count_before` (tabela ainda existe)
  - `create_index`: COUNT em `pg_indexes` — preview nao cria
  - `drop_index`: COUNT em `pg_indexes` — preview nao remove
- Falha de qualquer = stop condition #3.

---

## Notas

- F03-E06 finaliza o PRD MUST v1 (14 tools). Apos verify, restam apenas F04 (hardening: matriz PG 13-16, smoke ponta-a-ponta, observability)
- Pattern `ddl-sql.ts` espelha `dml-sql.ts` da F02-E05 — promove consistencia mesmo a custo de leve duplicacao de boilerplate
- `findDependentViews` em `catalog.ts` e reutilizavel — `describe_table` pode incorporar em v1.x para enriquecer output
- Estrutura de plans previsivel: W1 ddl-sql + catalog extensions (1 plan), W2 5 tools paralelas (5 plans), W3 registry + smoke (1 plan) = 7 plans
