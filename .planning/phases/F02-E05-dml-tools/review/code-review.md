# Code Review — F02-E05 DML Tools

**Fase:** F02-E05-dml-tools
**Revisado em:** 2026-05-24
**Arquivos analisados:** 10 (5 src + 5 tests)
**Reviewer:** agent-code-reviewer

---

## Veredicto

**CHANGES REQUESTED**

Um finding HIGH (desvio documentado do P03 — regex de renumeracao com risco de corretude em
edge case especifico) requer resolucao ou aceitacao formal antes do merge. Nenhum finding CRITICAL
foi identificado: nao ha bypass de Zod, nao ha SQL injection, nao ha mutacao em modo preview.

---

## Resumo

| Severidade | Quantidade |
|---|---|
| Criticos | 0 |
| Altos | 1 |
| Medios | 2 |
| Baixos | 3 |

---

## Findings

---

### [HIGH] Regex de renumeracao de placeholders em `whereSqlForEstimate` — off-by-one quando SET contem colunas com valor null

**Arquivo:** `src/tools/update-rows.ts:41-47`

**Descricao:**

O handler calcula `nSetParams` contando apenas os valores de `input.set` que NAO sao `null`:

```ts
const nSetParams = Object.values(input.set as Record<string, unknown>).filter(
  (v) => v !== null,
).length;
```

O problema esta na semantica de `buildUpdateSql`: TODAS as colunas de SET geram params `$N`,
inclusive as que possuem valor `null` — elas geram `"col" = $N` com o valor `null` passado
como parametro. Isso esta correto no builder (`setParams.push(value)` em `dml-sql.ts:122`
nao tem condicional para null). Portanto, o numero de params que o SET efetivamente consume
e `Object.keys(input.set).length`, NAO `Object.values(...).filter(v => v !== null).length`.

**Cenario de falha concreta:**

```ts
// input.set = { deleted_at: null, name: 'bob' }
// buildUpdateSql produz:
//   SET "deleted_at" = $1, "name" = $2 WHERE "id" = $3
//   setParams = [null, 'bob']    (2 params)
//   whereSql  = '"id" = $3'

// handler calcula:
//   nSetParams = 1  (filtra null — so conta 'bob')
//   whereSqlForEstimate = '"id" = $3'.replace($N -> N - 1)
//                       = '"id" = $2'   (ERRADO — devia ser $1)
```

A query construida em `estimateAffected` seria:
`SELECT count(*) FROM "public"."users" WHERE "id" = $2`
passando `whereParams = [<valor do id>]` como `params[0]`.
O Postgres receberia `$2` sem binding para `$2` — erro de runtime
(`bind message supplies 1 parameters, but prepared statement requires 2`).

Em outras palavras: o bug e silenciado quando NENHUM campo do SET e null (caso mais comum),
mas falha com erro do Postgres em modo preview quando qualquer campo de SET tiver valor null.
Nao e uma vulnerabilidade de seguranca, mas e uma falha de corretude em caminho coberto pela
spec (spec §3 "null em set/values vira $N literal NULL").

**Correto seria:**

```ts
// Correto: contar todos os params de SET (incluindo null — todos geram $N no builder)
const nSetParams = Object.keys(input.set as Record<string, unknown>).length;
```

Ou, melhor ainda (alternativa arquitetonica ja sugerida pelo proprio executor no 03-summary.md):
expor `whereSql` normalizado (com `$1..$M`) diretamente em `buildUpdateSql` ou em uma funcao
auxiliar `buildWhereClause(where, 1)`, eliminando a necessidade do regex no handler.

**Fix minimo (corretor de emergencia):**

```ts
// Linha 41 — substituir filter por contagem total de keys do SET
const nSetParams = Object.keys(input.set as Record<string, unknown>).length;
```

**Fix preferido (D49 / arquitetura limpa):**

Adicionar `whereSqlNormalized` (placeholder comecando em $1) ao tipo `BuiltMutationSql`:

```ts
// em dml-sql.ts
export type BuiltMutationSql = BuiltSql & {
  whereSql: string;           // placeholders a partir do offset de SET (para UPDATE final)
  whereSqlNormalized: string; // placeholders a partir de $1 (para estimateAffected)
  whereParams: ReadonlyArray<unknown>;
};
```

Isso elimina o regex por completo e e mais seguro para qualquer combinacao futura.

---

### [MEDIUM] Regex `/\$(\d+)/g` nao e errado, mas fragil para casts colados `$N::type`

**Arquivo:** `src/tools/update-rows.ts:47`

**Descricao:**

O regex `replace(/\$(\d+)/g, ...)` substitui toda ocorrencia de `$` seguido de digitos.
Dentro do escopo atual (builders que produzem apenas `"col" = $N`), isso e seguro.
Entretanto, se `buildWhereClause` evoluir para suportar casts explicitos (ex: `"created_at" = $2::timestamptz`),
o regex capturaria o `$2` corretamente (pois `::` nao faz parte de `\d+`), portanto o cenario
de cast nao quebra em si.

O risco real e diferente: como o regex e aplicado sobre a string inteira de `whereSql`,
qualquer futuro suporte a literais `$N` em posicoes diferentes do padrao atual (ex: operador `LIKE $N || '%'`)
poderia renumerar de forma incorreta. O comentario no codigo descreve o intento mas nao
documenta o invariante que `whereSql` so contera `$N` produzidos por `buildWhereClause`.

**Recomendacao:** Se o fix HIGH acima for adotado (expor `whereSqlNormalized`), este item
desaparece. Se for mantido o regex como solucao interim, adicionar comentario explicito:

```ts
// INVARIANTE: whereSql so contem placeholders $N gerados por buildWhereClause
// (formato "col" = $N ou col IS NULL). Sem literais de usuario, sem casts colados.
// Renumeracao: subtrai nSetParams de cada indice.
```

---

### [MEDIUM] Teste unitario de `findRequiredColumns` nao verifica o SQL emitido

**Arquivo:** `tests/unit/catalog.test.ts:188-196`

**Descricao:**

O test "passa o oid como parametro" valida que `params = [42]`, mas nao verifica o SQL.
A query usa `$1::oid` como cast — se o cast fosse removido, o Postgres aceitaria um integer
normal mas perderia a semantica OID. Mais importante: o test nao verifica que o SQL contem
`AND NOT a.attisdropped` e `AND a.attnotnull = true`, que sao os filtros criticos de
corretude da funcao. Se um refactor remover esses filtros, os tests de unidade nao pegariam.

**Recomendacao:** Adicionar assert sobre o SQL passado para `query`:

```ts
const [sql] = mockQuery.mock.calls[0]!;
expect(sql).toContain('attnotnull');
expect(sql).toContain('attisdropped');
expect(sql).toContain('$1::oid');
```

---

### [LOW] Cobertura de branch 75% em `insert-row.ts` (ramo `?? 0` nao atingivel)

**Arquivo:** `src/tools/insert-row.ts:45`

**Descricao:**

```ts
return { result: r.rows, affectedRows: r.rowCount ?? 0 };
```

O ramo `?? 0` (fallback quando `rowCount` e null) nunca e atingido em um INSERT real —
o pg sempre retorna `rowCount` para DML. O mesmo padrao existe em `delete-rows.ts:47`.
A cobertura reportada e 75% branches em insert e 50% em delete.

Isso e uma limitacao aceitavel (a propria execucao reportou com justificativa). Mas pode ser
documentado com um comentario explicativo ou transformado em assertion:

```ts
// pg garante rowCount >= 0 para DML; ?? 0 e defesa contra tipos incorretos
```

Nao e bloqueante — apenas ruido de cobertura.

---

### [LOW] `insert_row` nao chama `assertTableExists` antes de `findRequiredColumns` quando `values = {}`

**Arquivo:** `src/tools/insert-row.ts:24-25`

**Descricao:**

O codigo esta correto — `assertTableExists` e chamada na linha 24 e retorna o `oid` usado em
`findRequiredColumns` na linha 25. A sequencia esta certa. Mas ha um detalhe:
em `DEFAULT VALUES`, `findRequiredColumns` retorna todas as colunas NOT NULL sem default,
e o warning vai aparecer mesmo que a tabela so tenha colunas com default (caso `defaults_only`
no test 4). Neste caso o warning fica vazio (`[]`) — comportamento correto.

O ponto menor e que a funcao `findRequiredColumns` e chamada SEMPRE, mesmo quando `confirm: true`
(execute path). Nesse caminho, o warning nao e usado. Isso e uma query de catalogo extra em
cada execute de insert. Para o ambiente dev/local definido na spec (D51 justifica latencia extra
aceitavel em preview), isso e aceitavel, mas poderia ser otimizado:

```ts
// Chamar findRequiredColumns apenas em modo preview
const required = input.confirm ? [] : await findRequiredColumns(oid);
```

Nao e bloqueante — latencia da query em `pg_attribute` e desprezivel para dev/local.

---

### [LOW] Test de `update_rows` nao valida `estimatedRows` no preview com SET contendo null

**Arquivo:** `tests/integration/tools/update-rows.test.ts`

**Descricao:**

O test 7 ("where com null — IS NULL atualiza row") usa `confirm: true` (execute), nao
exercita o preview com `where null` + `set com valor`. O bug HIGH identificado acima
(contagem errada de `nSetParams` quando SET tem null) nao seria detectado pela suite atual
em modo preview, pois nenhum integration test chama `updateRows.handler` com
`confirm: false` E com algum valor de `set` sendo `null`.

Exemplo de caso que revelaria o bug:

```ts
it('preview com set contendo null - estimatedRows correto', async () => {
  const result = await updateRows.handler({
    table: 'users',
    set: { status: null },   // null em SET -> $1 no SQL
    where: { id: 1 },        // WHERE usa $2 -> nao pode renumerar para $1 errado
    confirm: false,
  });
  expect(result.mode).toBe('preview');
  expect((result as any).estimatedRows).toBe(1);
});
```

**Recomendacao:** Adicionar este caso apos o fix do bug HIGH.

---

## Pontos Positivos

**`dml-sql.ts` — builders puros:** Implementacao exemplar. `escapeIdent` e invocado em cada
identifier (keys de values, set, where, schema, table). Valores sempre via `$N`, nunca inline.
`null` em WHERE corretamente gera `IS NULL` sem param; `null` em SET/VALUES gera `$N` com
valor passado ao pg. `DEFAULT VALUES` para values vazio esta correto. Indexacao de `$N` entre
SET e WHERE sem off-by-one. RETURNING respeitado: `[]` omite a clausula, `['*']` gera `RETURNING *`,
array customizado escapa cada coluna via `escapeIdent`.

**`identifier.ts` — `escapeIdent`:** Valida string vazia e NUL byte antes de escapar.
Duplicacao correta de aspas internas. Stop #4 (identifier injection) coberto com test
`'evil"col'` -> `'"evil""col"'`.

**`delete-rows.ts` — FK warnings:** Uso correto de `listAffectedDependencies` de F02-E04.
Nenhum raw input do usuario chega ao `where` de `estimateAffected` — o `built.whereSql`
e produzido exclusivamente pelo builder controlado.

**Zod schemas:** `.strict()` em todas as 3 tools. `confirm: z.boolean()` puro (sem coerce).
`where` e `set` com `.refine(o => Object.keys(o).length > 0, ...)` corretos. Empty `values`
em insert sem refine — correto (DEFAULT VALUES e valido). Stop conditions #3 (MISSING_WHERE
bypass) e verificadas em todos os testes de integration.

**`findRequiredColumns` — SQL:** Parametrizado via `$1::oid`. `attisdropped = false` no WHERE.
`attnotnull = true` filtro correto. `attnum > 0` exclui colunas de sistema. `has_default`
mapeado corretamente para `hasDefault` (camelCase).

**Defense-in-depth (stop condition #1):** Todos os 3 integration test files incluem o teste
"preview NAO muta" com assert de count idempotente — o requisito mais critico da fase.

**`withDryRun` consumido corretamente:** As 3 tools passam `build` como closure que retorna
`{ sql, params }` pre-construidos; `execute` recebe `(sql, params)` do `withDryRun` (nao re-build).
Isso garante que o SQL exibido no preview e o mesmo SQL executado.

**Prohibitions do spec §7 verificadas:**
- Sem concat de key sem escapeIdent
- Sem operadores avancados no where
- `confirm: z.boolean()` puro sem coerce
- `assertTableExists` em cada tool antes de buildXxxSql
- RETURNING apenas em insert
- Sem bulk insert
- Sem multi-statement
- Sem default exports, sem `as any` sem reason, sem `console.log`

---

## Recomendacoes Nao-Bloqueantes

1. **Refatorar `buildUpdateSql` para expor `whereSqlNormalized`** — elimina o regex por completo
   e torna `update-rows.ts` mais simples. Ja identificado pelo proprio executor no 03-summary.md.
   Idealmente implementado junto com o fix do bug HIGH antes de avancar para F03.

2. **`findRequiredColumns` chamada apenas em preview** — pequena otimizacao de latencia:
   chamar `findRequiredColumns` somente quando `confirm === false`. Para o ambiente dev/local
   a diferenca e negligivel, mas e a semantica correta (warnings nao sao exibidos em execute).

3. **Adicionar asserts de SQL nos testes unit de `findRequiredColumns`** — garante que os
   filtros criticos (`attnotnull`, `attisdropped`, `$1::oid`) nao sejam removidos
   silenciosamente em um refactor futuro.

4. **Integration test de preview com SET null em `update_rows`** — adicionar apos o fix HIGH
   para fechar a lacuna de cobertura identificada no finding LOW acima.

---

## Checklist de Prohibitions do Spec §7

| Prohibition | Status |
|---|---|
| Concat de key sem escapeIdent | CONFORME |
| Raw input passado para estimateAffected | CONFORME |
| Operadores avancados no where | CONFORME |
| `confirm: 'true'` aceito (string) | CONFORME — `z.boolean()` puro |
| Skip de assertTableExists | CONFORME — em cada tool antes do build |
| RETURNING em update/delete | CONFORME — apenas em insert |
| Bulk insert (array em values) | CONFORME |
| Multi-statement em qualquer build | CONFORME |
| `console.log` runtime | CONFORME |
| Default exports | CONFORME |
| `as any` sem reason | CONFORME — `as Record<string, unknown>` tipado corretamente |
| Vazar DATABASE_URL | CONFORME |
