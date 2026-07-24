# decisions.md — F01-E02 Schema Tools

> Decisoes herdam de F01-E01 (`/F01-E01-foundation/decisions.md`). Aqui registram-se apenas as **novas** especificas a este epic.

## D17 — Fonte primaria: `pg_catalog` (com fallback a `information_schema`)
- **Opcoes:** `information_schema` (SQL standard, portavel); `pg_catalog` (nativo, mais rapido, mais detalhe)
- **Escolha:** `pg_catalog` em todas as queries primarias; `information_schema` apenas quando `pg_catalog` nao oferece equivalente direto
- **Justificativa:** `.planning/context/pitfalls.md` item 6 — `information_schema` e lento em DBs grandes; `pg_catalog` da acesso a `reltuples`, `pg_get_indexdef`, `pg_get_constraintdef` que sao mais ricos
- **Trade-off:** menos portavel (so Postgres); aceitavel pois o projeto e Postgres-only
- **Reversivel:** sim

## D18 — Identificadores via parametros `$1`/`$2` (jamais concat)
- **Opcoes:** concat de strings; `pg.escapeIdentifier()`; parametros `$1`/`$2`
- **Escolha:** **sempre** parametros, mesmo para nomes de schema/table (que sao valores string nas queries de catalog, nao DDL)
- **Justificativa:** elimina classe inteira de SQL injection sem precisar de `escapeIdentifier`; queries de catalog usam `WHERE n.nspname = $1`, nao `FROM <schema>.<table>`
- **Trade-off:** nao podemos consultar `SELECT * FROM <schema>.<table>` para preview; nao precisamos disso em E02 (so catalog)
- **Reversivel:** sim

## D19 — Input schema: Zod + `zod-to-json-schema`
- **Reafirma D08 de F01-E01.** Cada tool define seu Zod schema (`z.object({...})`) e usa helper `inputSchemaFromZod(schema)` (em `src/tools/registry.ts`) para emitir o JSON Schema.
- **Justificativa:** tipos TS automaticos no handler (`z.infer<typeof schema>`); validacao runtime via `schema.parse(args)` no handler; JSON Schema gerado uma vez no boot
- **Trade-off:** zod 3 nao tem `toJSONSchema` nativo (esta na v4); a lib `zod-to-json-schema` mantida; aceitavel
- **Reversivel:** sim

## D20 — Default schema = `'public'` em todas as tools
- **Justificativa:** caso 99%; documentado no PRD
- **Reversivel:** sim

## D21 — Schemas/tables inexistentes em tools de listagem -> array vazio
- **Opcoes:** erro `TABLE_NOT_FOUND` ou array vazio
- **Escolha:** `list_tables`, `list_indexes`, `list_constraints` (quando schema invalido) retornam `[]`; **apenas** `describe_table` e `list_constraints` (com table especifico) lancam `TABLE_NOT_FOUND` se a tabela e o item central da pergunta
- **Justificativa:** "lista de N" sem matches e `[]` (sinal normal); "descreva X" sem X e erro (sinal de input errado)
- **Trade-off:** ligeiramente assimetrico; aceitavel
- **Reversivel:** sim

## D22 — Output keys em camelCase
- **Opcoes:** preservar snake_case do catalog (`nspname`, `relname`) ou converter para camelCase
- **Escolha:** camelCase (`rowEstimate`, `primaryKey`, `onDelete`)
- **Justificativa:** consistencia com convencoes JS/TS; cliente MCP em JS-land consome melhor
- **Trade-off:** mapping no handler de cada tool; encapsulado em `formatColumn`/`formatConstraint`/`formatIndex`
- **Reversivel:** sim

## D23 — Helper `assertTableExists` em `src/db/catalog.ts`
- **Opcoes:** cada tool checa por si; helper compartilhado; query oid e if-null
- **Escolha:** helper `assertTableExists(schema, table): Promise<{ oid: number }>` em `src/db/catalog.ts`. Retorna o `c.oid` (Postgres object id) para uso em outras queries dentro do mesmo handler (evita re-lookup)
- **Justificativa:** DRY; resolucao `regclass` falha cedo; oid e estavel durante a request
- **Trade-off:** uma query extra por handler; ~5ms; aceitavel
- **Reversivel:** sim

## D24 — Mappers em `src/db/catalog.ts`
- **Escolha:** `formatColumn(row): { name, type, nullable, default, position }`, `formatConstraint(row): { ... }`, `formatIndex(row): { ... }`
- **Justificativa:** centraliza shape conversion + camelCase; tools so executam query e chamam mapper
- **Trade-off:** um arquivo a mais
- **Reversivel:** sim

## D25 — `inputSchemaFromZod` helper compartilhado
- **Local:** `src/tools/registry.ts`
- **Implementacao:** `function inputSchemaFromZod(schema: ZodType): Record<string, unknown> { return zodToJsonSchema(schema, { target: 'jsonSchema7' }) as Record<string, unknown> }`
- **Justificativa:** cada tool nao precisa importar `zod-to-json-schema` direto
- **Reversivel:** sim

## D26 — Cada integration test starts proprio container (sem globalSetup ainda)
- **Opcoes:** container compartilhado via globalSetup; container por arquivo
- **Escolha:** mantem padrao de F01-E01 — cada arquivo `tests/integration/tools/*.test.ts` chama `startPg('16')` em `beforeAll`, `--no-file-parallelism` ja garante serializacao
- **Justificativa:** consistencia com pattern existente; introducao de globalSetup seria refactor maior (afetaria F01-E01 tests tambem)
- **Trade-off:** 5 novos arquivos = 5 containers (=~25s extra serial). Aceitavel; se F04 mostrar lentidao, introduzir globalSetup
- **Reversivel:** sim (refactor moderado)

## D27 — `describe_table.foreignKeys.onDelete/onUpdate` via `con.confdeltype` / `con.confupdtype`
- **Mapping:** `'a'` -> `'NO ACTION'`, `'r'` -> `'RESTRICT'`, `'c'` -> `'CASCADE'`, `'n'` -> `'SET NULL'`, `'d'` -> `'SET DEFAULT'`
- **Justificativa:** valores diretos de `pg_constraint`; nao precisar parsear `pg_get_constraintdef`
- **Reversivel:** sim

## D28 — `format_type(atttypid, atttypmod)` para tipo de coluna
- **Escolha:** usar `format_type` ao inves de joinar `pg_type` manualmente
- **Justificativa:** funcao do Postgres ja entrega `"varchar(50)"`, `"numeric(10,2)"`, `"timestamp with time zone"` corretamente formatado
- **Trade-off:** se o tipo for desconhecido, retorna `"???"` (stop condition #1)
- **Reversivel:** sim

---

## Alternativas descartadas
| Alternativa | Por que descartada |
|---|---|
| `information_schema.columns` para colunas | Mais lento; nao da defaults em alguns casos; perde tipos exatos |
| Parsear `pg_get_constraintdef` para FK | Texto livre; parsing fragil; `con.conkey`/`con.confkey` arrays sao estruturados |
| `pg.escapeIdentifier()` para nome de schema | Nao precisa: usamos `WHERE n.nspname = $1` (valor parametro) |
| Auto-discovery de tools via filesystem | Magia em troca de pouca economia (5 imports manuais) |
| globalSetup compartilhado de Testcontainer | Refactor maior; defer para F04 se for dor |
| Pagination em `list_tables`/`list_indexes` | <200 tabelas no PRD; adicionar em v1.x se necessario |

## Decisoes deferidas
- Pagination/limits — v1.x se DB tipico exceder 200 tabelas
- Suporte a `gin`/`gist`/`brin` indexes em `list_indexes` — incluso no output mas formato de columns pode precisar de adapter por method (FT19/F03 vai precisar isso para `create_index`)
- Tool `list_databases` — fora do escopo v1 (PRD: single-DB)
- Tool `list_locks` — fora do escopo v1 (SHOULD no PRD)
- Resources MCP de schema (URI `postgres://schema/...`) — SHOULD v1.x

## Riscos abertos
- **Tipo customizado / extension** (PostGIS geometry, citext, etc.) — `format_type` pode retornar nome correto, mas a tool nao tem tratamento especial. Risco baixo para v1 dev/local.
- **Latency em DBs com schema search_path complexo** — todas as queries usam `pg_catalog.` qualificado para evitar interferencia (heranca pitfalls item 10).
