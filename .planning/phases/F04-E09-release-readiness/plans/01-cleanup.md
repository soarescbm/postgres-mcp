# Plan 01 — Cleanup selecionado de LOWs acumulados

**Wave:** W1 (paralelo com P02/P03)
**Feature(s) cobertas:** Cleanup obrigatorio (F03-E06 MED) + selecao (LOWs estruturais)
**Spec sections:** §2 entregavel 3; §3 (3 categorias cleanup); §5 +5-6 tests novos; §6 stops 3/4; §7 prohibitions
**Decisoes aplicadas:** D85 (3 categorias: obrigatorio/selecao/deferido)
**Dependencias:** estado atual F04-E08 completo (407 tests verde + 1 skip)

## Required Context
- `.planning/phases/F04-E09-release-readiness/spec.md` — §3 categorias completas; §5 ACs
- `.planning/phases/F04-E09-release-readiness/decisions.md` — D85
- `src/db/ddl-sql.ts` (linha ~53 — regex `\s` em `validateColumnType`)
- `src/tools/drop-table.ts` (linhas 3-4 — imports duplicados de `catalog.js`)
- `tests/unit/identifier.test.ts` (pattern de testes existentes)
- `tests/integration/db/dry-run-e2e.test.ts` (6 tests existentes — pattern de table com counts)
- `tests/integration/tools/update-rows.test.ts` + `delete-rows.test.ts` (pattern de assertTableExists test)

---

## T01-1 — Cleanup obrigatorio: regex `\s` + imports duplicados

**Files (2):** `src/db/ddl-sql.ts` (modify), `src/tools/drop-table.ts` (modify)

**Actions (5):**

1. **`src/db/ddl-sql.ts` — regex `\s` → ` ` literal:**
   Localizar `validateColumnType` (linha ~53). Atual regex:
   ```ts
   const TYPE_RE = /^[a-zA-Z][a-zA-Z0-9_ ]*(\(\s*\d+(\s*,\s*\d+)?\s*\))?(\s*\[\])?$/;
   ```
   Trocar `\s` por ` ` literal apenas DENTRO dos grupos de parens/brackets:
   ```ts
   const TYPE_RE = /^[a-zA-Z][a-zA-Z0-9_ ]*(\( *\d+( *, *\d+)? *\))?( *\[\])?$/;
   ```
   - **Atencao:** `[a-zA-Z0-9_ ]*` (com espaco literal) permanece — necessario para tipos como `timestamp with time zone`
   - Mudanca afeta apenas conteudo dos parens (precisao/escala) e o `[]` opcional
   - Regression: `numeric(\n10,\n2)` agora throw; `numeric(10, 2)` (com espaco simples) continua passando

2. **`src/tools/drop-table.ts` — merge imports duplicados:**
   Atual (linhas 3-4):
   ```ts
   import { assertTableExists } from '../db/catalog.js';
   import { findDependentViews } from '../db/catalog.js';
   ```
   Merge:
   ```ts
   import { assertTableExists, findDependentViews } from '../db/catalog.js';
   ```

3. **Verificacao baseline (antes dos tests de regression):**
   ```bash
   cd /Users/paulosoares/Projetos/postgres-mcp
   npm run typecheck && npm run lint
   npm run test:unit -- --run
   ```
   Esperado: 248 tests passando (sem regressao).

4. **Atencao: regex pode quebrar tests existentes em `ddl-sql.test.ts`** se algum usa `\n`/`\t` em parens. Verificar via:
   ```bash
   grep -n "validateColumnType\|numeric(\|varchar(" tests/unit/ddl-sql.test.ts
   ```
   Se algum test usa `numeric(10, 2)` (espaco simples), continua passando. Tests com `\n` em parens precisam ajuste (mas o plan original ja garante que regex aceitava `\n` antes — esses tests provavelmente nao existem).

5. **PG_VERSION=16 integration sanity check:** rodar suite integration para confirmar que nenhum tool quebra com o regex mais restritivo (improvavel — todos os usos atuais usam parens "limpos").

**Acceptance:**
- [ ] `npm run typecheck && lint` zero
- [ ] 248 unit tests continuam verde (sem regressao)
- [ ] Regex mais restritivo aplicado em `validateColumnType`
- [ ] `drop-table.ts` so tem 1 linha de import de `catalog.js`

---

## T01-2 — Tests unit do cleanup: \0 cases + regex regression

**Files (2):** `tests/unit/identifier.test.ts` (modify), `tests/unit/ddl-sql.test.ts` (modify)

**Actions (5):**

1. **`tests/unit/identifier.test.ts` — 3 tests novos para `\0`:**
   Localizar describe de `escapeIdent`. Adicionar:
   ```ts
   it('rejeita \\0 sozinho', () => {
     expect(() => escapeIdent('\0')).toThrow(/Invalid identifier/);
   });

   it('rejeita \\0 no inicio da string', () => {
     expect(() => escapeIdent('\0abc')).toThrow(/Invalid identifier/);
   });

   it('rejeita \\0 no fim da string', () => {
     expect(() => escapeIdent('abc\0')).toThrow(/Invalid identifier/);
   });
   ```
   Test existing `'foo\0bar'` (middle) ja existe; estes complementam edge cases.

2. **`tests/unit/ddl-sql.test.ts` — regression test do regex:**
   Localizar describe `validateColumnType`. Adicionar:
   ```ts
   it('rejeita type com newline em parens (regression F03-E06 MED)', () => {
     expect(() => validateColumnType('numeric(\n10,\n2)')).toThrow(/Invalid column type/);
   });

   it('rejeita type com tab em parens', () => {
     expect(() => validateColumnType('numeric(\t10,\t2)')).toThrow(/Invalid column type/);
   });

   it('continua aceitando numeric(10, 2) com espaco simples (sanity)', () => {
     expect(() => validateColumnType('numeric(10, 2)')).not.toThrow();
   });
   ```

3. **Verificacao:**
   ```bash
   npm run test:unit -- --run
   ```
   Esperado: 248 + 6 = ~254 unit tests.

4. **Cobertura mantida:** `src/db/ddl-sql.ts` continua >=90% (esta em 100% — branches novos do regex restritivo nao adicionam paths nao-cobertos)

5. **Atencao:** o test "continua aceitando" e sanity check — protege contra over-restriction. Se passar com a regex original tambem, ok — confirma que mudou apenas o conteudo dos parens.

**Acceptance:**
- [ ] +3 tests `\0` em `identifier.test.ts` verde
- [ ] +3 tests regex regression em `ddl-sql.test.ts` verde
- [ ] Total unit: ~254 (era 248)
- [ ] Cobertura mantida

---

## T01-3 — Tests integration do cleanup: erro real em dry-run-e2e + TABLE_NOT_FOUND em update/delete

**Files (3):** `tests/integration/db/dry-run-e2e.test.ts` (modify), `tests/integration/tools/update-rows.test.ts` (modify), `tests/integration/tools/delete-rows.test.ts` (modify)

**Actions (5):**

1. **`dry-run-e2e.test.ts` — Test #7 erro real de DB (F02-E04 LOW #1 cleanup):**
   Adicionar apos os 6 tests existentes:
   ```ts
   it('erro real de DB em execute (NOT NULL violation) propaga + estado consistente', async () => {
     // Pre-criar tabela com NOT NULL constraint
     await query("DROP TABLE IF EXISTS t_constraint");
     await query("CREATE TABLE t_constraint (id serial PRIMARY KEY, name text NOT NULL)");
     const beforeCount = await countT('t_constraint');

     // Tentar INSERT que viola NOT NULL via withDryRun com confirm:true
     let caught: unknown;
     try {
       await withDryRun({
         confirm: true,
         build: () => ({
           sql: 'INSERT INTO t_constraint(name) VALUES($1)',
           params: [null],  // viola NOT NULL
         }),
         preview: async () => ({ estimatedRows: 1, warnings: [] }),
         execute: async (sql, params) => {
           const r = await query(sql, params);
           return { result: r, affectedRows: r.rowCount ?? 0 };
         },
       });
     } catch (e) {
       caught = e;
     }

     // Erro propagou
     expect(caught).toBeInstanceOf(McpError);
     expect((caught as McpError).data).toMatchObject({ code: 'CONSTRAINT_VIOLATION', pgCode: '23502' });

     // Estado consistente (statement atomico — count nao muda)
     const afterCount = await countT('t_constraint');
     expect(afterCount).toBe(beforeCount);

     // Cleanup
     await query('DROP TABLE t_constraint');
   });
   ```

2. **`update-rows.test.ts` — Test TABLE_NOT_FOUND:**
   ```ts
   it('rejeita TABLE_NOT_FOUND quando tabela nao existe', async () => {
     let caught: unknown;
     try {
       await updateRows.handler({
         table: 'no_such_table_xyz_update',
         set: { name: 'x' },
         where: { id: 1 },
         confirm: true,
       });
     } catch (e) {
       caught = e;
     }
     expect(caught).toBeInstanceOf(McpError);
     expect((caught as McpError).data).toMatchObject({ code: 'TABLE_NOT_FOUND' });
   });
   ```

3. **`delete-rows.test.ts` — Test TABLE_NOT_FOUND (espelho do anterior):**
   ```ts
   it('rejeita TABLE_NOT_FOUND quando tabela nao existe', async () => {
     let caught: unknown;
     try {
       await deleteRows.handler({
         table: 'no_such_table_xyz_delete',
         where: { id: 1 },
         confirm: true,
       });
     } catch (e) {
       caught = e;
     }
     expect(caught).toBeInstanceOf(McpError);
     expect((caught as McpError).data).toMatchObject({ code: 'TABLE_NOT_FOUND' });
   });
   ```

4. **Verificacao:**
   ```bash
   PG_VERSION=16 npx vitest run \
     tests/integration/db/dry-run-e2e.test.ts \
     tests/integration/tools/update-rows.test.ts \
     tests/integration/tools/delete-rows.test.ts \
     --no-file-parallelism
   ```

5. **Acceptance global:**
   Apos T01-1 + T01-2 + T01-3, suite total esperada: 248 + 6 (unit cleanup) = 254 unit; 159 + 3 (integration cleanup) = 162 integration. **Total: ~416 tests verde**.

**Acceptance:**
- [ ] +1 test erro real em dry-run-e2e.test.ts verde
- [ ] +1 test TABLE_NOT_FOUND em update-rows verde
- [ ] +1 test TABLE_NOT_FOUND em delete-rows verde
- [ ] Suites existentes (7 dry-run + 7 update + 7 delete) continuam verde

---

## Stop conditions herdadas (spec §6)
- **Stop #3** (regex fix quebra tests existentes): T01-2 inclui sanity check `numeric(10, 2)` com espaco simples — se falhar, regex foi over-restricted
- **Stop #4** (cleanup gera regressao em algum dos 407 tests): suite completa rodada apos cleanup detecta

## Notas
- Itens **deferidos** explicitamente em D85 (NAO aplicar): `escapeIdent('   ')` doc, `findRequiredColumns` em execute path, branch `?? 0`, partitioned tables em drop_table, branches edge case em ddl-sql/drop-table
- Cleanup conservador — escolha consciente de aplicar **APENAS** o que tem valor de seguranca/correcao
