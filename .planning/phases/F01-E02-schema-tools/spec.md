# spec.md — F01-E02 Schema Tools

**Phase slug:** `F01-E02-schema-tools`
**Foco:** 5 tools MCP de leitura/schema (read-only, sem dry-run)
**Features cobertas:** FT04 (list_schemas), FT05 (list_tables), FT06 (describe_table), FT07 (list_indexes), FT08 (list_constraints)
**Entrada:** F01-E01 done (toolchain + server + pool + helpers), spec/decisions/context atualizados
**Saida esperada:** 5 tools registradas em `tools/index.ts`, cada uma cobrindo seu user story (US-01, US-02), respondendo em <500ms para bancos com ate 200 tabelas

---

## 1. Persona

Engenheiro TypeScript senior + operador Postgres com fluencia em:
- `pg_catalog` (`pg_namespace`, `pg_class`, `pg_attribute`, `pg_index`, `pg_constraint`, `pg_attrdef`, `pg_am`) — fonte primaria
- `information_schema` apenas onde `pg_catalog` nao oferece equivalente direto
- Funcoes `pg_get_indexdef`, `pg_get_constraintdef`, `format_type`, `pg_get_userbyid`
- Zod 3 + `zod-to-json-schema` para inputSchema das tools MCP
- vitest + Testcontainers (helper `startPg` ja em `tests/helpers/postgres.ts`)

Stack inalterada de F01-E01. Skills ativas: nenhuma alem do que ja esta em `CLAUDE.md` + `.planning/context/`.

---

## 2. Objective

Adicionar **5 tools MCP read-only** ao registro (`src/tools/index.ts`) e provar que:

1. `tools/list` via cliente MCP retorna as 5 tools com `inputSchema` JSON Schema valido — verificavel via smoke test do servidor.
2. Cada tool responde corretamente para casos golden (tabela simples, PK composta, FK com cascade, index unique, schema vazio) — verificavel via integration tests por tool.
3. Latency p95 <500ms para banco com ate 200 tabelas — verificavel via teste de carga simples no maior bench (`list_tables` + `describe_table`).

---

## 3. Inputs

### Tools a registrar

Todas seguem o pattern: arquivo proprio em `src/tools/<slug>.ts`, exporta `tool: ToolDef`, registrada via barrel `src/tools/index.ts`. Cada uma usa Zod para definir o input + `zodToJsonSchema()` para emitir o `inputSchema`.

| Tool | Input (Zod) | Output shape | Fonte primaria |
|---|---|---|---|
| `list_schemas` | `{ include_system?: boolean = false }` | `[{ name: string, owner: string }]` | `pg_namespace` |
| `list_tables` | `{ schema?: string = 'public', include_views?: boolean = false }` | `[{ name, schema, type, rowEstimate }]` (type: `'table' \| 'view' \| 'materialized_view'`) | `pg_class` + `pg_namespace` |
| `describe_table` | `{ table: string, schema?: string = 'public' }` | `{ schema, name, columns[], primaryKey[], foreignKeys[], constraints[], indexes[] }` | `pg_attribute` + `pg_constraint` + `pg_index` + `pg_attrdef` |
| `list_indexes` | `{ schema?: string = 'public', table?: string \| null }` | `[{ name, table, schema, columns[], unique, method }]` | `pg_index` + `pg_class` + `pg_am` |
| `list_constraints` | `{ table: string, schema?: string = 'public' }` | `[{ name, type, columns[], definition? }]` (type: `'PRIMARY KEY' \| 'UNIQUE' \| 'FOREIGN KEY' \| 'CHECK'`) | `pg_constraint` + `pg_attribute` |

### Entidades adicionadas
| Nome | Local | Responsabilidade |
|---|---|---|
| `inputSchemaFromZod` helper | `src/tools/registry.ts` (ampliar) | `<T>(schema: ZodType<T>): Record<string, unknown>` — converte Zod -> JSON Schema |
| `assertTableExists` | `src/db/catalog.ts` (novo) | helper compartilhado por `describe_table` e `list_constraints` (lookup em `pg_class` + namespace; lanca McpError TABLE_NOT_FOUND) |
| `formatColumn`, `formatConstraint`, `formatIndex` | `src/db/catalog.ts` | mappers de row pg -> shape de output (camelCase) |

### Regras
- Identificadores (schema/tabela) **sempre via parametros** (`WHERE n.nspname = $1 AND c.relname = $2`); **nunca** concat em SQL
- Default schema `'public'` em todas as tools que aceitam schema
- Schemas/tabelas inexistentes em tools de listagem (`list_tables`, `list_indexes`) -> **array vazio** (nao erro)
- `describe_table` e `list_constraints` em tabela inexistente -> `McpError TABLE_NOT_FOUND`
- Output keys em camelCase (`rowEstimate`, `primaryKey`, `foreignKeys`)
- Tipos de coluna via `format_type(atttypid, atttypmod)` (ja inclui length/precision em "varchar(50)", "numeric(10,2)")

---

## 4. Output Format

### Estrutura adicionada/modificada
```
postgres-mcp/
├── src/
│   ├── db/
│   │   └── catalog.ts          # NEW: helpers de catalog (queries reusaveis + mappers)
│   └── tools/
│       ├── index.ts            # MODIFIED: tools[] agora exporta as 5 tools
│       ├── registry.ts         # MODIFIED: + inputSchemaFromZod helper
│       ├── list-schemas.ts     # NEW
│       ├── list-tables.ts      # NEW
│       ├── describe-table.ts   # NEW
│       ├── list-indexes.ts     # NEW
│       └── list-constraints.ts # NEW
└── tests/
    └── integration/
        └── tools/
            ├── list-schemas.test.ts
            ├── list-tables.test.ts
            ├── describe-table.test.ts
            ├── list-indexes.test.ts
            └── list-constraints.test.ts
```

### Shape exato de `describe_table` (referencia para implementacao)
```ts
{
  schema: string,
  name: string,
  columns: Array<{
    name: string,
    type: string,           // "uuid", "varchar(50)", "numeric(10,2)", "timestamptz", "jsonb"
    nullable: boolean,
    default: string | null, // SQL expression ("gen_random_uuid()", "'pending'::text")
    position: number,       // attnum
  }>,
  primaryKey: string[],     // [] se nao ha PK
  foreignKeys: Array<{
    name: string,
    columns: string[],
    references: { schema: string, table: string, columns: string[] },
    onDelete: 'CASCADE' | 'SET NULL' | 'SET DEFAULT' | 'RESTRICT' | 'NO ACTION',
    onUpdate: 'CASCADE' | 'SET NULL' | 'SET DEFAULT' | 'RESTRICT' | 'NO ACTION',
  }>,
  constraints: Array<{ name: string, type: 'UNIQUE' | 'CHECK', definition: string }>,
  indexes: Array<{ name: string, columns: string[], unique: boolean, method: string }>,
}
```

### Convencoes (inherit de F01-E01)
- Sem default exports
- ESM imports relativos com `.js`
- Cada tool exporta `tool: ToolDef` no formato `defineTool({ name, description, inputSchema, handler })`

---

## 5. Quality Criteria

### Build & lint
- [ ] `npm run typecheck` zero erros
- [ ] `npm run lint` zero warnings
- [ ] `npm run build` gera `dist/` com as 5 tools

### Testes
- [ ] `npm run test` (unit + integration) verde
- [ ] Cobertura `src/tools/` >=70% (todos os 5 arquivos)
- [ ] Cobertura `src/db/catalog.ts` >=80%
- [ ] Cobertura combinada do projeto >=60% (gate intermediario; F04 ira a >=70%)

### Integration tests por tool (minimo)
- [ ] `list_schemas`: cobre default (exclui system), `include_system=true` mostra `pg_*`, ordenacao alfabetica
- [ ] `list_tables`: cobre tabela simples, view, materialized view (opt-in), schema vazio (array vazio), `rowEstimate` populado, latency <500ms com 200 tabelas
- [ ] `describe_table`: cobre PK simples, PK composta, FK com `ON DELETE CASCADE`, FK com `SET NULL`, UNIQUE, CHECK, multiplos indexes, defaults com expressao, tabela inexistente -> `TABLE_NOT_FOUND`
- [ ] `list_indexes`: cobre btree padrao, unique, composto, gin (opcional), filtro por table
- [ ] `list_constraints`: cobre PK, UNIQUE, FK, CHECK; tabela inexistente -> `TABLE_NOT_FOUND`

### Smoke MCP atualizado
- [ ] `tools/list` agora retorna 5 tools com `name`, `description`, `inputSchema` valido (JSON Schema com `type: 'object'`, `properties`, `additionalProperties`)
- [ ] `tools/call name='list_schemas'` retorna content text com JSON array

---

## 6. Stop Conditions (minimo 5)

1. **Tipo desconhecido em `format_type`** — se algum tipo de coluna nao formatar (retorna `???`), parar e investigar; pode indicar tipo customizado nao mapeado pelo pg.
2. **FK composta extraida errada** — se tabela tem FK em (col_a, col_b) referencing (other_a, other_b) e o output retorna so um par, parar e revisar a extracao do `con.conkey` array contra `con.confkey`.
3. **`pg_catalog` queries em DB grande (>1000 tabelas) excedem 1s** — parar e adicionar filtros / `LIMIT`. spec NFR alvo e <500ms para 200 tabelas; degradacao linear ate 1000 e aceitavel mas alem disso nao.
4. **Tabela inexistente nao gera `TABLE_NOT_FOUND`** em `describe_table` ou `list_constraints` — parar e revisar `assertTableExists`.
5. **SQL injection em schema/table parametros** — qualquer suspeita de path direto (sem $1/$2) -> parar e refatorar; **rodar lint manual** procurando concat de string em SQL.
6. **`inputSchema` (de `zod-to-json-schema`) nao valida no SDK** — se o cliente MCP rejeitar o schema, parar e checar versao de `zod-to-json-schema`; pode precisar de adapter custom.

---

## 7. Prohibitions

### Especificas a F01-E02
- ❌ Concatenar strings de SQL com nomes de schema/table — **sempre** via `$1`/`$2` parametros
- ❌ `information_schema` quando `pg_catalog` oferece o mesmo dado (excecao: `check_constraints.consrc` para CHECK definition em pg 12+ que requer `pg_get_constraintdef`)
- ❌ Retornar `row.column_name as is` — converter sempre para camelCase no handler
- ❌ Trazer dependencia de pg-query-emscripten ou similar (parsing de SQL fora de escopo aqui)
- ❌ Tools com side-effect (estes 5 sao todos read-only; nenhum `INSERT`/`UPDATE`/`DELETE`/DDL)

### Globais (heranca de F01-E01)
- ❌ `console.log` em codigo runtime (apenas `log.error`/`log.warn`)
- ❌ `default exports`
- ❌ `// @ts-ignore` sem comentario `// reason: ...`
- ❌ Logar `DATABASE_URL` completa
- ❌ Importar do `dist/` em outro `src/*`

---

## 8. Definition of Done

```bash
npm ci
npm run typecheck                                 # zero erros
npm run lint                                      # zero warnings
npm run build                                     # dist/ gerado

npm run test:unit -- --coverage                   # verde
PG_VERSION=16 npm run test:integration            # verde — 5 novos arquivos + reuso dos de F01-E01

# Smoke MCP — lista 5 tools
{
  printf '%s\n' '{"jsonrpc":"2.0","method":"tools/list","id":1}'
  sleep 0.3
} | timeout 3 node dist/index.js
# stdout esperado: result.tools.length === 5

# Smoke MCP — chama list_schemas em uma DB qualquer
DATABASE_URL=postgresql://user:pass@localhost:5432/db {
  printf '%s\n' '{"jsonrpc":"2.0","method":"tools/call","params":{"name":"list_schemas","arguments":{}},"id":2}'
  sleep 0.3
} | timeout 3 node dist/index.js
# stdout esperado: result.content[0].text e JSON array com ao menos {name:"public"}
```

Resultados esperados:
1. Lint e typecheck retornam zero
2. Coverage `src/tools/` >=70%, `src/db/catalog.ts` >=80%
3. Smoke `tools/list` retorna 5 tools com inputSchema JSON Schema valido
4. Smoke `tools/call list_schemas` retorna JSON com schema `public` ao menos
5. Stop conditions nao disparadas
