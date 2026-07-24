# decisions.md — F03-E06 DDL Tools

> Herda D01-D58 (F01 + F02-E04 + F02-E05). Aqui novas D59-D70 especificas a F03-E06.

## D59 — Estrutura: 5 tools + helper compartilhado `ddl-sql.ts`
- **Opcoes:**
  - (a) cada tool monta DDL inline
  - (b) `src/db/ddl-sql.ts` centralizado com builders puros
  - (c) classe abstrata `DdlTool`
- **Escolha:** (b) — espelha pattern `dml-sql.ts` (validado em F02-E05). Builders por tool + helpers internos (`validateColumnType`, `validateOnDelete`). Unit testavel em isolamento; DRY entre 5 tools.
- **Trade-off:** +1 arquivo source; ganho em testability e revisao centralizada
- **Reversivel:** sim

## D60 — Column type via regex defensiva (sem placeholder DDL)
- **Problema:** Postgres NAO aceita `CREATE TABLE x (col $1)`. Type strings DEVEM ser interpolados.
- **Opcoes:**
  - (a) whitelist exata (~20 tipos)
  - (b) regex restritiva
  - (c) trust + Postgres rejeita
- **Escolha:** (b) — regex `/^[a-zA-Z][a-zA-Z0-9_ ]*(\(\s*\d+(\s*,\s*\d+)?\s*\))?(\s*\[\])?$/`. Cobre:
  - `text`, `integer`, `boolean`, `uuid`, `jsonb`, `bytea`
  - `varchar(255)`, `numeric(10,2)`, `char(N)`
  - `timestamp with time zone`, `timestamp without time zone`, `time with time zone`
  - `text[]`, `integer[]` (1-D arrays)
  - Custom types simples (`my_enum`)
- **Rejeita:** `;`, `--`, `'`, `"`, brackets aninhados, multi-statement payloads
- **Trade-off:** quoted types (`"My Type"`), multi-dim arrays (`text[][]`), e composite types nao suportados em v1
- **Reversivel:** sim — relaxar regex e backwards-compatible

## D61 — `default` strings sao raw — caller responsabiliza
- **Problema:** mesmo motivo de D60 — DDL nao aceita `DEFAULT $1`.
- **Escolha:** Zod `default: z.string().optional()`. Passa raw para SQL. JSDoc no builder declara:
  > ATENCAO: `default` NAO e sanitizado e e interpolado literalmente no SQL. Deve ser construido pela tool (cliente MCP), JAMAIS interpolado a partir de input de usuario final. Use literais SQL validos: `'static_text'`, `42`, `now()`, `CURRENT_TIMESTAMP`, `false`.
- **Justificativa:** mesmo padrao de `where` em F02-E04 HIGH (D HIGH); cliente MCP e o agente autenticado (Claude/usuario do CLI) — nao publico
- **Trade-off:** caller bugado pode introduzir SQL via default. Mitigacao: documentacao + review
- **Reversivel:** sim — adicionar validador de literais SQL depois

## D62 — `on_delete` via Zod enum (whitelist)
- **Opcoes:**
  - (a) `z.string()` + validacao no builder
  - (b) `z.enum(['CASCADE', 'SET NULL', 'SET DEFAULT', 'RESTRICT', 'NO ACTION'])`
- **Escolha:** (b) — runtime-enforced pelo proprio Zod, sem precisar de logica adicional
- **Justificativa:** impossivel passar valor invalido pelo Zod parse; mensagem de erro automatica
- **Reversivel:** sim — adicionar mais variants e backwards-compatible

## D63 — `drop_table` dependencies: FKs + views/MVs via helper novo
- **Opcoes:**
  - (a) so FKs (reusa `listAffectedDependencies` de F02-E04)
  - (b) FKs + views/MVs dependentes
  - (c) detalhar tipo de dependencia + cascade behavior
- **Escolha:** (b) — novo helper `findDependentViews(oid)` em `src/db/catalog.ts`. Query consulta `pg_depend` JOIN `pg_rewrite` JOIN `pg_class` para listar entidades com `relkind IN ('v','m')` dependentes da tabela
- **Justificativa:** roadmap FT18 lista "view dependente" como cenario de teste; sem cobrir, preview omite info critica que faria o DROP falhar
- **Trade-off:** +1 query catalog em preview de drop_table
- **Reversivel:** sim

## D64 — `alter_table` action via Zod `discriminatedUnion`
- **Opcoes:**
  - (a) `action: z.object({ type: z.string(), ... })` + if/else no handler
  - (b) `z.discriminatedUnion('type', [variant1, variant2, ...])`
- **Escolha:** (b) — 5 variants tipados (`add_column`, `drop_column`, `rename_column`, `set_default`, `set_nullable`); cada um com seus proprios campos obrigatorios/opcionais
- **Justificativa:** type narrowing automatico no TS; JSON Schema gerado pelo `zod-to-json-schema` explicit-discriminated (cliente MCP entende as variants)
- **Trade-off:** schema verboso (~30 linhas)
- **Reversivel:** sim — colapsar para action: string seria refactor mecanico

## D65 — `create_index` auto-naming
- **Escolha:** `name` opcional. Se ausente → `idx_<table>_<col1>_<col2>...`. Sanitizar via regex `/[^a-zA-Z0-9_]/g → '_'`, truncar a 63 chars (limite Postgres NAMEDATALEN)
- **Justificativa:** roadmap FT19 lista como AC; UX melhor que forcar nome
- **Trade-off:** colisao de nomes em tabelas grandes (improvavel em dev/local); usuario pode override via `name`
- **Reversivel:** sim

## D66 — `drop_index` safety: warning para PK/UNIQUE indexes
- **Opcoes:**
  - (a) reject em preview (impede execute)
  - (b) warning no preview, Postgres rejeita execute naturalmente
  - (c) sem warning
- **Escolha:** (b) — query `pg_index.indisprimary` + `indisunique` em preview via novo `findIndexDetails(schema, name)`. Warning para PK: `"Dropping a PRIMARY KEY index — Postgres will reject; drop the constraint instead via alter_table"`. UNIQUE indexes: warning `"This is a UNIQUE constraint index — dropping it may break referential integrity"`.
- **Justificativa:** preview informa antes do erro; usuario pode override (Postgres rejeita por seguranca)
- **Reversivel:** sim

## D67 — `IF NOT EXISTS` / `IF EXISTS` per roadmap
- **Escolha:**
  - `create_table.if_not_exists: z.boolean().default(false)` → `CREATE TABLE IF NOT EXISTS ...`
  - `drop_table.if_exists: z.boolean().default(false)` → `DROP TABLE IF EXISTS ...`
  - `drop_index.if_exists: z.boolean().default(false)` → `DROP INDEX IF EXISTS ...`
- **Justificativa:** idempotencia para scripts de setup; suprime erros de "ja existe" / "nao existe"
- **Reversivel:** sim

## D68 — `confirm: z.boolean()` puro (heranca da pre-condicao framework)
- **Escolha:** todas as 5 tools usam `z.boolean().default(false)` sem coerce. Heranca de D-MED4 de F02-E04 e D56 de F02-E05.
- **Reversivel:** N/A — invariante do framework

## D69 — Estrutura de testes: integration por tool + unit do builder
- **Escolha:**
  - **Unit:** `tests/unit/ddl-sql.test.ts` — minimo 35 casos cobrindo 5 builders + `validateColumnType` + `validateOnDelete`
  - **Integration por tool:** 5 arquivos com Testcontainer e defense-in-depth de "preview NAO muta DDL real" via COUNT em `pg_class`/`pg_indexes`
  - **Smoke:** estender `server.test.ts` para 14 tools (era 9)
- **Justificativa:** invariante geral provada em E04; pattern de F02-E05 replicado; "preview NAO muta" e o caminho critico por DDL ter side-effects irreversiveis sem cascade
- **Reversivel:** sim

## D70 — Cobertura targets
- **Escolha:**
  - `src/db/ddl-sql.ts` >= 90% (vs 95% de dml-sql — mais codigo, mais branches de alter_table)
  - `src/tools/{create,alter,drop}-{table,index}.ts` >= 80%
  - `src/db/catalog.ts` >= 95% (manter, com adicoes)
  - Cobertura global >= 78% (manter)
- **Justificativa:** modulo critico de seguranca; baixa tolerancia em ddl-sql
- **Trade-off:** mais tempo em test writing
- **Reversivel:** sim

---

## Alternativas descartadas

| Alternativa | Por que descartada |
|---|---|
| Whitelist exata de tipos | Postgres tem >40 tipos built-in + extensoes; whitelist incompleta forca usuarios a esperar PRs; regex defensiva cobre dinamicamente |
| Validar `default` por SQL parser | Adiciona complexidade enorme (libpg-query parseaPLpgSQL inline); D61 trade-off aceitavel para v1 |
| `alter_table` multi-action em 1 statement | `ALTER TABLE t ADD COLUMN a, ADD COLUMN b` valido em Postgres mas spec roadmap pede 1 acao por chamada; v1.x extensao |
| Constraints CHECK em `create_table.columns` | Out of scope v1 (roadmap FT16 nao lista); v1.x |
| Index methods alem de btree (`gin`, `gist`, `hash`, `brin`) | v1.x — exigem validacao de `WITH` options e `WHERE` clauses (partial indexes); escopo gerenciavel |
| Particionamento, herança, expression indexes | Out of scope v1 |
| Multi-dim arrays (`text[][]`) | Postgres trata `text[][]` como `text[]` (arrays sao dynamic-dim); confusing; rejected by regex; v1.x se demanda |
| Custom types em quotes (`"My Type"`) | Caso edge raro; aspas no input quebram regex de D60; v1.x |

## Decisoes deferidas (para F03-E06.1 ou F04)

- Constraints CHECK / EXCLUSION em `create_table`
- `alter_table.add_constraint` / `drop_constraint`
- Index methods: gin, gist, hash, brin + partial indexes (`WHERE`) + expression indexes (`(lower(email))`)
- `alter_index` (rename)
- Particionamento e herança de tabelas
- Multi-action `alter_table` em 1 statement
- `CREATE TABLE LIKE other_table` e `CREATE TABLE AS SELECT`
- Materialized view DDL (`CREATE MATERIALIZED VIEW`, refresh, etc.)
- Sequences DDL (`CREATE SEQUENCE`, `ALTER SEQUENCE`)
- Trigger / function DDL

## Riscos abertos

- **`findDependentViews` pode ser slow em DBs com muitas views** — query `pg_depend` join transitivamente pode ser cara. Mitigacao: filtrar por `deptype = 'n'` (normal dependency); aceitavel em dev/local; v1.x considerar cache de catalogo
- **Type regex e permissiva demais** — aceita `foo bar baz` (sequencias de identifiers separadas por espaco), que nao e tipo valido em SQL. Postgres rejeita em CREATE — usuario recebe erro do parser. Aceitavel — defesa em profundidade tras alem disso seria parser SQL completo
- **`auto-name de index` pode colidir** — `idx_users_email` ja existe? Postgres rejeita com `42P07` (`duplicate_table`). Mensagem clara via `wrapDbError`. Mitigacao em v1.x: adicionar sufixo numerico
- **`drop_index` em PK** — Postgres rejeita em runtime; preview avisa. Mas o codigo de erro retornado (`2BP01` `dependent_objects_still_exist`) talvez nao esteja mapeado em `wrapDbError` — verificar e adicionar se preciso (provavelmente sim)
- **`alter_table.drop_column` cascade** — preview pode chamar `listAffectedDependencies` mas filtrar por coluna especifica (nao por tabela inteira) requer query mais complexa em `pg_constraint`. Decisao: para v1, mostrar TODAS as FKs da tabela como "potentially affected" sem precisar qual coluna; v1.x refinar
