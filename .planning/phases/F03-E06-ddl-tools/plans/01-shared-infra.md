# Plan 01 — Shared infra: catalog extensions + `ddl-sql.ts`

**Wave:** W1 (sequencial)
**Feature(s) cobertas:** Pre-requisitos transversais para FT16-FT20
**Spec sections:** §3 entidades (`findDependentViews`, `findIndexDetails`, 5 builders, `validateColumnType`, `validateOnDelete`); §5 unit ≥35 casos; §6 stops 1/2/6/7
**Decisoes aplicadas:** D59 (helper centralizado), D60 (regex de tipo), D62 (on_delete enum — Zod-side; helper para SQL building), D63 (findDependentViews), D66 (findIndexDetails)
**Dependencias:** F02-E04 (`escapeIdent`, `escapeQualifiedRef`); F01-E02 (`catalog.ts` com `assertTableExists` + tipos)
**Saidas que P02-P06 consomem:** 5 builders + 2 catalog helpers

## Required Context
- `.planning/phases/F03-E06-ddl-tools/spec.md` — §3 entidades, §5 unit, §6 stops
- `.planning/phases/F03-E06-ddl-tools/decisions.md` — D59, D60, D62, D63, D66
- `src/db/identifier.ts` (`escapeIdent`, `escapeQualifiedRef`)
- `src/db/dml-sql.ts` (pattern de builders — espelhar shape)
- `src/db/catalog.ts` (pattern de helpers + tipo `Column`)
- `tests/unit/catalog.test.ts` (pattern de mock `vi.mock('../../src/db/query.js')`)
- `tests/unit/dml-sql.test.ts` (pattern de unit tests)

---

## T01-1 — Catalog extensions: `findDependentViews` + `findIndexDetails` + unit tests

**Files (2):** `src/db/catalog.ts` (modify), `tests/unit/catalog.test.ts` (modify)

**Actions (5):**
1. Em `src/db/catalog.ts`, exportar `findDependentViews(oid: number): Promise<Array<{ schema: string; name: string; kind: 'view' | 'materialized_view' }>>`. SQL parametrizado via `$1::oid`:
   ```sql
   SELECT DISTINCT
          n.nspname::text AS schema,
          c.relname::text AS name,
          CASE c.relkind WHEN 'v' THEN 'view' ELSE 'materialized_view' END AS kind
     FROM pg_catalog.pg_depend d
     JOIN pg_catalog.pg_rewrite r ON r.oid = d.objid
     JOIN pg_catalog.pg_class c ON c.oid = r.ev_class
     JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE d.refobjid = $1::oid
      AND d.deptype = 'n'
      AND c.relkind IN ('v', 'm')
      AND c.oid <> $1::oid
    ORDER BY n.nspname, c.relname
   ```
   `DISTINCT` evita duplicacao (uma view pode ter multiplas regras).
2. Em `src/db/catalog.ts`, exportar `findIndexDetails(schema: string, name: string): Promise<{ indrelid: number; indisprimary: boolean; indisunique: boolean } | null>`. SQL:
   ```sql
   SELECT i.indrelid::int AS indrelid,
          i.indisprimary AS indisprimary,
          i.indisunique AS indisunique
     FROM pg_catalog.pg_index i
     JOIN pg_catalog.pg_class c ON c.oid = i.indexrelid
     JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = $1 AND c.relname = $2
    LIMIT 1
   ```
   Retorna `null` se indice nao encontrado.
3. Unit tests para `findDependentViews` em `tests/unit/catalog.test.ts` (3+ casos): tabela com 1 view dependente / com view + materialized view / sem dependencies (retorna `[]`). Use o mock `vi.mock('../../src/db/query.js')` existente.
4. Unit tests para `findIndexDetails` (3+ casos): indice normal (`indisprimary: false, indisunique: false`) / indice PK / indice UNIQUE / nao encontrado (retorna `null`).
5. Cada test verifica tambem `expect(sql).toContain(...)` para markers criticos (`pg_depend`, `pg_rewrite`, `deptype = 'n'`, `pg_index`, `indisprimary`) — pattern herdado do MED #3 de F02-E05.

**Acceptance:**
- [ ] `npm run typecheck && npm run lint` zero
- [ ] 6+ unit tests novos em `catalog.test.ts` verde (3 findDependentViews + 3 findIndexDetails)
- [ ] Cobertura `src/db/catalog.ts` >= 95% (mantida)
- [ ] Total tests apos T01-1: 168 + 6 = ~174

---

## T01-2 — `ddl-sql.ts` builders + validate helpers + unit tests

**Files (2):** `src/db/ddl-sql.ts` (new), `tests/unit/ddl-sql.test.ts` (new)

**Actions (7):**

1. **`validateColumnType(type: string): void`** (helper interno, exportado): regex `/^[a-zA-Z][a-zA-Z0-9_ ]*(\(\s*\d+(\s*,\s*\d+)?\s*\))?(\s*\[\])?$/`. Throw `Error('Invalid column type: <input>')` se nao matchear. JSDoc explicito sobre escopo (sem custom types em quotes, sem multi-dim arrays).

2. **`validateOnDelete(action: string): string`** (helper interno, exportado): aceita apenas `CASCADE | SET NULL | SET DEFAULT | RESTRICT | NO ACTION`. Throw se invalido. **Nota:** Zod ja valida no caller, mas defesa em profundidade no builder.

3. **`buildCreateTable({ name, schema, columns, ifNotExists }): BuiltSql`**:
   - `CREATE TABLE [IF NOT EXISTS] <ref> (<cols>[, <composite_pk>])`
   - Cada coluna: `"col" <type> [NULL|NOT NULL] [DEFAULT <raw>] [PRIMARY KEY] [UNIQUE] [REFERENCES "schema"."tbl"("col") [ON DELETE <action>]]`
   - PK inline so se houver exatamente 1 coluna com `primary_key: true`. Se >1 → composite PK em clausula separada (`, PRIMARY KEY ("col1", "col2")`).
   - **CRITICO:** identifiers via `escapeIdent`; type via `validateColumnType`; default raw (D61); on_delete via `validateOnDelete`.
   - Retorna `{ sql, params: [] }` — DDL nao usa params.

4. **`buildAlterTable({ table, schema, action }): BuiltSql`**: dispatcher por `action.type`:
   - `add_column`: `ALTER TABLE <ref> ADD COLUMN "col" <type> [NOT NULL] [DEFAULT <raw>]`
   - `drop_column`: `ALTER TABLE <ref> DROP COLUMN "col" [CASCADE]`
   - `rename_column`: `ALTER TABLE <ref> RENAME COLUMN "old" TO "new"`
   - `set_default`: se `default` undefined → `DROP DEFAULT`; senao `SET DEFAULT <raw>`
   - `set_nullable`: `nullable: true` → `DROP NOT NULL`; `false` → `SET NOT NULL`
   - Returna `{ sql, params: [] }`. Cada sub-action e uma funcao interna pequena.

5. **`buildDropTable({ table, schema, cascade, ifExists }): BuiltSql`**:
   - `DROP TABLE [IF EXISTS] <ref> [CASCADE]`
   - `{ sql, params: [] }`

6. **`buildCreateIndex({ table, schema, columns, unique, name, method }): BuiltSql`**:
   - Se `name` undefined: gerar `idx_<table>_<col1>_<col2>...`, sanitizar via regex `/[^a-zA-Z0-9_]/g → '_'`, truncar a 63 chars
   - `CREATE [UNIQUE] INDEX "<name>" ON <ref> [USING <method>] ("col1", "col2", ...)`
   - `method` validado (so `btree` em v1 — Zod ja restringe, mas defesa em profundidade aqui tambem)
   - `{ sql, params: [] }`

7. **`buildDropIndex({ name, schema, ifExists }): BuiltSql`**:
   - `DROP INDEX [IF EXISTS] <schema_ref>.<index_ref>`
   - `{ sql, params: [] }`

**Unit tests em `tests/unit/ddl-sql.test.ts` — minimo 35 casos:**

- **`validateColumnType`** (5+):
  - Aceita: `'text'`, `'varchar(255)'`, `'numeric(10,2)'`, `'timestamp with time zone'`, `'text[]'`, `'my_enum'`
  - Rejeita: `'text; DROP TABLE'`, `'-- comment'`, `"'string'"`, `'varchar(255'` (parens desbalanceados — opcional)

- **`validateOnDelete`** (3+): aceita 5 variants, rejeita `'cascade'` (lowercase), `'DELETE'`, `''`

- **`buildCreateTable`** (10+):
  - 1 col simples: `CREATE TABLE "public"."t" ("id" integer)`
  - PK inline: `... ("id" integer PRIMARY KEY)`
  - PK composta: `..., PRIMARY KEY ("a", "b")`
  - NOT NULL: `"col" text NOT NULL`
  - DEFAULT: `"col" text DEFAULT 'static'`
  - UNIQUE inline: `"col" text UNIQUE`
  - FK simples: `"user_id" integer REFERENCES "public"."users"("id")`
  - FK com on_delete: `... REFERENCES ... ON DELETE CASCADE`
  - FK em schema diferente: `... REFERENCES "other"."tbl"("id")`
  - IF NOT EXISTS: `CREATE TABLE IF NOT EXISTS ...`
  - Tipos variados em 1 tabela: text + integer + numeric(10,2) + jsonb + timestamptz + boolean
  - Stop #1: tipo invalido (`text; DROP TABLE`) throw via validateColumnType

- **`buildAlterTable`** (10+):
  - `add_column` minimal: `ALTER TABLE "public"."t" ADD COLUMN "x" text`
  - `add_column` com NOT NULL + default: `ADD COLUMN "x" text NOT NULL DEFAULT 'foo'`
  - `drop_column` simples: `DROP COLUMN "x"`
  - `drop_column` cascade: `DROP COLUMN "x" CASCADE`
  - `rename_column`: `RENAME COLUMN "old" TO "new"`
  - `set_default` com valor: `ALTER COLUMN "x" SET DEFAULT 42`
  - `set_default` sem valor (DROP): `ALTER COLUMN "x" DROP DEFAULT`
  - `set_nullable: true`: `ALTER COLUMN "x" DROP NOT NULL`
  - `set_nullable: false`: `ALTER COLUMN "x" SET NOT NULL`
  - Schema/table escape em todos: `"my""schema"."my""table"` com aspas internas

- **`buildDropTable`** (3+): simples, cascade, if_exists, ambos

- **`buildCreateIndex`** (6+):
  - Simples: `CREATE INDEX "idx_t_a" ON "public"."t" USING btree ("a")`
  - UNIQUE: `CREATE UNIQUE INDEX ...`
  - Composto: `("a", "b")`
  - Custom name: respeita o passado
  - Auto-name: `idx_<table>_<col1>_<col2>` sanitizado e truncado em 63 chars (teste com tabela de nome longo)

- **`buildDropIndex`** (2+): simples, if_exists

**Acceptance:**
- [ ] `npm run typecheck && npm run lint` zero
- [ ] 35+ unit tests verde
- [ ] Cobertura `src/db/ddl-sql.ts` >= 90%
- [ ] Total tests apos T01-2: ~174 + 35 = ~209 unit

---

## Stop conditions herdadas (spec §6)
- **Stop #1** (type injection): unit test em `validateColumnType` com `'text;DROP TABLE'` deve throw
- **Stop #2** (identifier injection): unit test em `buildCreateTable` com schema/table contendo `"` deve gerar `""` quoted
- **Stop #6** (cobertura `ddl-sql.ts` < 85%): 35+ tests devem garantir >=90%
- **Stop #7** (`buildCreateTable` ignora ordem): teste que columns na ordem `[a, b, c]` gera SQL com `"a", "b", "c"` (nao reordenar)
