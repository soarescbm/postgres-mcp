# Execution Summary — Plan 01 (Shared infra)

**Wave:** W1 (sequencial)
**Executado em:** 2026-05-24
**Status:** ✅ done

## Tasks completadas
- **T01-1** Catalog extensions: `findDependentViews(oid)` + `findIndexDetails(schema, name)` em `src/db/catalog.ts`
- **T01-2** `src/db/ddl-sql.ts` — 5 builders (`buildCreateTable`/`buildAlterTable`/`buildDropTable`/`buildCreateIndex`/`buildDropIndex`) + 2 validators (`validateColumnType`/`validateOnDelete`) + tipos `BuiltSql`/`ColumnDef`/`AlterAction`

## Arquivos criados/modificados
**Criados:**
- `src/db/ddl-sql.ts`
- `tests/unit/ddl-sql.test.ts`

**Modificados:**
- `src/db/catalog.ts` — `+findDependentViews` + `+findIndexDetails`
- `tests/unit/catalog.test.ts` — 11 novos testes (5 findDependentViews + 6 findIndexDetails)

## Testes adicionados
| Arquivo | Testes |
|---|---|
| `catalog.test.ts` | +11 |
| `ddl-sql.test.ts` | +58 (10 validateColumnType + 8 validateOnDelete + 15 buildCreateTable + 11 buildAlterTable + 4 buildDropTable + 6 buildCreateIndex + 2 buildDropIndex + 2 extras) |
| **Total** | **+69 unit tests** (168 → 237) |

## Gates verificados
- [x] `npm run typecheck` exit 0
- [x] `npm run lint` exit 0
- [x] `npm run test:unit -- --run` — 237 tests passando
- [x] Cobertura `src/db/ddl-sql.ts` **100% statements** / 98.18% branches / 100% funcs
- [x] Cobertura `src/db/catalog.ts` mantida >= 95%

## Stop conditions verificadas
- **Stop #1** (type injection): `validateColumnType('text; DROP TABLE')` throw ✅
- **Stop #2** (identifier injection): `buildCreateTable` com schema `my"schema` gera `"my""schema"` ✅
- **Stop #6** (cobertura `ddl-sql.ts`): 100% atingido ✅
- **Stop #7** (ordem de columns): test explicito verifica ordem `[a,b,c]` preservada ✅

## Decisoes aplicadas
- D59 (helper centralizado), D60 (regex de tipo), D62 (on_delete whitelist), D63 (findDependentViews), D66 (findIndexDetails), D65 (auto-name truncado a 63 chars)

## Desvios
1. **Auto-name test scope adjustment**: assertion original `expect(sql).not.toContain('-')` falhava porque SQL completo inclui `ON "public"."my-table"` (hifen no nome da tabela). Corrigido para extrair apenas o nome do indice via regex. Logica do builder correta — apenas escopo do assert ajustado.
2. **Bug em `findDependentViews` revelado em P04**: `ORDER BY n.nspname, c.relname` em SELECT DISTINCT exige aliases. Correcao aplicada durante P04 W2: `ORDER BY schema, name`.

## Notas para W2
- 5 tools podem consumir `buildXxxSql` + `findDependentViews`/`findIndexDetails`
- Bug do ORDER BY ja corrigido no codigo entregue
