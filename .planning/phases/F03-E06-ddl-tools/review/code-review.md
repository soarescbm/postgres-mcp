# Code Review — F03-E06 DDL Tools

**Fase:** F03-E06-ddl-tools
**Reviewer:** agent-code-reviewer
**Data:** 2026-05-24
**Arquivos revisados:** 18 (9 src + 9 tests)

---

## Veredicto

### APPROVED

Nenhum finding critico ou alto. As 5 prohibitions de segurança do §7 estão todas satisfeitas. O código pode ser mergeado. Os 3 findings médios/baixos documentados abaixo são recomendações para F04 ou sprints futuros.

---

## Resumo

- **Criticos:** 0
- **Altos:** 0
- **Medios:** 1
- **Baixos:** 3
- **Desvios verificados:** 2 (ambos corretos e adequados)

---

## Findings

### [MEDIUM] Regex `\s` aceita newlines dentro dos parênteses de precisão — `src/db/ddl-sql.ts:53`

**Descrição:**

O grupo `(\s*\d+(\s*,\s*\d+)?\s*)` em `validateColumnType` utiliza `\s`, que em JavaScript faz match de `\n`, `\r` e `\t` além de espaço. Isso permite que uma string como `numeric(\n10,\n2)` passe na validação e seja interpolada no SQL gerado.

```ts
// ddl-sql.ts:53
const valid = /^[a-zA-Z][a-zA-Z0-9_ ]*(\(\s*\d+(\s*,\s*\d+)?\s*\))?(\s*\[\])?$/.test(type);
```

**Avaliação adversarial:**

- `numeric(\n10,\n2)` — **passa** no regex (verificado)
- `text\n; DROP TABLE` — **bloqueado** (`;` fora do charset permitido)
- `text\r` (trailing CR) — **bloqueado** (`$` âncora impede)
- Bidi override chars (`‪`, etc.) — **bloqueados** (fora do charset `[a-zA-Z0-9_ ]`)

O payload que passa (`numeric(\n10,\n2)`) é funcionalmente equivalente a `numeric(10,2)` para o Postgres (DDL aceita whitespace), portanto **não existe risco de injeção de statements adicionais**. O `;` e outros chars perigosos continuam bloqueados.

**Impacto real:** O SQL retornado no campo `sql` do `DryRunResult` ficaria multiline, o que viola o invariante documentado em `spec.md §4` ("DDL gerado em uma linha") e pode causar estranheza em logs/clientes que renderizam o SQL.

**Sugestão de fix** (F04):

Trocar `\s` por ` ` (espaço literal) dentro dos grupos de precisão:

```ts
const valid = /^[a-zA-Z][a-zA-Z0-9_ ]*(\( *\d+( *, *\d+)? *\))?( *\[\])?$/.test(type);
```

Isso mantém a permissividade de espaços (necessária para `varchar( 255 )`) mas rejeita newlines e tabs.

---

### [LOW] Dois imports separados de `catalog.js` em `drop-table.ts` — `src/tools/drop-table.ts:3-4`

**Descrição:**

```ts
import { assertTableExists } from '../db/catalog.js';
import { findDependentViews } from '../db/catalog.js';
```

O eslint do projeto não tem a regra `no-duplicate-imports` configurada (confirmado em `eslint.config.js`), portanto o lint passa sem erro. Funcional e correto, mas viola a convenção de imports consolidados.

**Sugestão:** Mesclar em uma linha:

```ts
import { assertTableExists, findDependentViews } from '../db/catalog.js';
```

---

### [LOW] `relkind` mismatch entre `tryGetTableOid` e `assertTableExists` — `src/tools/drop-table.ts:34` vs `src/db/catalog.ts:91`

**Descrição:**

`tryGetTableOid` (local em `drop-table.ts`) filtra `relkind = 'r'` (tabelas regulares), enquanto `assertTableExists` em `catalog.ts` filtra `relkind IN ('r','p')` (inclui tabelas particionadas).

Para uma tabela particionada (`relkind = 'p'`):
1. `tryGetTableOid` retorna `null`
2. `assertTableExists` encontra a tabela (não lança erro)
3. `tableOid = null` → o bloco de preview pula a consulta de dependências (`fkDeps` e `viewDeps`)
4. **Preview retorna warnings vazios mesmo que existam FKs ou views dependentes**

**Severidade:** Baixa — tabelas particionadas estão fora do escopo v1 (documentado em `decisions.md` seção "Alternativas descartadas"). Em `dev/local`, o usuário raramente usará particionamento.

**Sugestão para F04:** Padronizar `tryGetTableOid` para incluir `'p'` no filtro, ou extrair `tryGetTableOid` para `catalog.ts` reutilizando a mesma query de `assertTableExists` (retornando `null` em vez de lançar).

---

### [LOW] Branches não cobertas: `ddl-sql.ts` (98.18%) e `drop-table.ts` (85.71%)

**`ddl-sql.ts` — 1 branch não coberta (~1/55):**

A branch provável é `nullable === true` explícito em `buildCreateTable`. Quando `col.nullable` é `true` (explícito), a expressão `col.nullable === false` avalia `false` pelo mesmo caminho que `col.nullable === undefined`. O código está correto, mas o coverage instrumenta os dois casos separadamente.

**Sugestão:** Adicionar 1 caso de teste com `nullable: true` explícito em `ddl-sql.test.ts > buildCreateTable`.

**`drop-table.ts` — ~1 branch não coberta de 7 (~85.71%):**

O caminho não coberto é `{ tableOid: null, if_exists: true, confirm: false }` — preview de tabela inexistente com `if_exists: true`. Neste caso `tableOid = null` faz o preview retornar warnings vazios sem consultar dependências. Funcionalmente correto e não é caminho de risco.

**Sugestão:** Adicionar 1 integration test ao `drop-table.test.ts`:

```ts
it('preview com if_exists=true e tabela inexistente: sem warnings', async () => {
  const result = await dropTable.handler({
    table: 'non_existent_xyz',
    if_exists: true,
    confirm: false,
  });
  expect(result.mode).toBe('preview');
  expect(result.warnings).toEqual([]);
});
```

---

## Desvios documentados — verificação

### Desvio 1 — `catalog.ts:findDependentViews`: fix `ORDER BY`

**Commit:** executado durante P04 W2 (E06 plan 04-summary.md).

**Bug original:**
```sql
ORDER BY n.nspname, c.relname
```
Em `SELECT DISTINCT ... n.nspname::text AS schema, c.relname::text AS name ...`, o Postgres exige que expressões no `ORDER BY` apareçam na select list. O cast `::text` cria uma expressão diferente de `n.nspname` → erro `ORDER BY expressions must appear in select list`.

**Fix aplicado:**
```sql
ORDER BY schema, name
```

**Avaliação:** O fix é **correto**. O Postgres aceita aliases do `SELECT list` em `ORDER BY` (conforme documentação oficial de `ORDER BY`). O `DISTINCT` continua funcionando corretamente — ele deduplica em `(schema, name, kind)` e a ordenação por `(schema, name)` é subconjunto válido da select list.

**Deveria ter sido detectado em P01?** Sim — a unit test de `findDependentViews` usa mock e nunca executa a query SQL real. Um integration test de P01 teria detectado o bug imediatamente (o Postgres rejeitaria a query no startup). Este é um ponto de atenção para a estratégia de teste do catalog: functions com SQL complexo (especialmente com `DISTINCT` + `ORDER BY`) devem ter ao menos 1 integration test smoke para validar que a query executa sem erro sintático.

**Classificação do desvio:** Correção de bug legítima; a modificação de `catalog.ts` no P04 era a ação correta sob a regra "modify only listed files unless it blocks the task".

---

### Desvio 2 — `errors.ts`: mapping `2BP01 → CONSTRAINT_VIOLATION`

**Adicionado em:** P06 (plan 06-summary.md).

**Contexto:** O código `2BP01` (`dependent_objects_still_exist`) é emitido pelo Postgres quando se tenta `DROP INDEX` em um index de PK constraint. Sem o mapping, o `wrapDbError` retornaria `DATABASE_ERROR` genérico sem `pgCode` semântico.

**Avaliação:** O mapping é **correto e necessário**. A semântica é adequada: `2BP01` é uma violação de constraint (há objetos dependentes). O test `4b` de `drop-index.test.ts` valida explicitamente `data?.pgCode === '2BP01'` e `data?.code === 'CONSTRAINT_VIOLATION'`.

O desvio foi corretamente documentado no plan 06 e é uma mudança de 1 linha em um arquivo de mapeamento estável.

---

## Pontos positivos

- **Defesa em profundidade completa em `on_delete`:** Zod enum no caller + `validateOnDelete` no builder. Impossível passar valor inválido em dois layers independentes.

- **`validateColumnType` na abertura de `add_column`:** O switch case `add_column` chama `validateColumnType(action.data_type)` na linha 158 de `ddl-sql.ts` antes de qualquer interpolação — o gate de segurança está no lugar certo, no builder, não dependendo do caller.

- **`escapeIdent` cobrindo todos os caminhos de identifier:** Schema, table, column, index name, FK target table e FK target column — todos passam por `escapeIdent` ou `escapeQualifiedRef`. Verificação adversarial com `'my"schema'` gera `"my""schema"` corretamente.

- **`withDryRun` como invariante de preview-não-muta:** A separação `confirm=false → preview only` é aplicada pelo framework (não pela tool), eliminando uma classe inteira de bugs onde a tool poderia esquecê-la.

- **Testes de stop conditions explicitamente nomeados:** Os testes marcam `Stop #1`, `Stop #2`, `Stop #3`, etc., tornando trivial auditar que cada stop condition tem cobertura real.

- **`findDependentViews` com filtro `c.oid <> $1::oid`:** Previne que a própria tabela apareça como dependente de si mesma (edge case real em materialized views que referem a si).

- **`drop_index` warning diferencia PK de UNIQUE:** PK tem mensagem explícita redirecionando para `alter_table`; UNIQUE tem mensagem sobre integridade referencial. UX correto e informativo.

- **Auto-name de index com sanitize + truncate + escapeIdent:** Tripla proteção: caracteres inválidos substituídos por `_`, truncado a 63 chars (NAMEDATALEN), então escapado como identifier. Sem risco de overflow ou injection.

- **`errors.ts` `SemanticDbCode` tipado:** O tipo union `SemanticDbCode` garante que novos códigos semânticos apareçam no type-system — qualquer código fora do union gera erro de compilação.

- **Cobertura de integration tests "preview-não-muta" em todas as 5 tools:** Defense-in-depth contra stop condition #3 testada com verificação real no `pg_class`/`pg_indexes`, não apenas assertion no mode.

---

## Recomendações não-bloqueantes

1. **F04:** Substituir `\s` por espaço literal no regex de `validateColumnType` para manter o invariante de DDL em linha única.

2. **F04:** Extrair `tryGetTableOid` de `drop-table.ts` para `catalog.ts` e padronizar o filtro `relkind IN ('r','p')`, eliminando o mismatch documentado.

3. **F04:** Considerar 1 integration test smoke para `findDependentViews` e `findIndexDetails` que execute a query SQL bruta contra Postgres real (sem mock) para detectar erros de sintaxe SQL antes de integrar em tools.

4. **Próxima fase:** Mesclar os dois imports de `catalog.js` em `drop-table.ts` como housekeeping.

5. **Riscos abertos de `decisions.md` para F04/v1.x:**
   - Auto-name de index pode colidir (Postgres retorna `42P07`); v1.x: adicionar sufixo numérico.
   - `alter_table.drop_column` com cascade lista todas as FKs da tabela, não só as da coluna alvo — falso positivo de warning aceito em v1, refinar em v1.x.
