# Code Review — F02-E04 Dry-Run Framework

## Veredicto

**CHANGES REQUESTED**

A invariante critica "preview nunca executa" esta provada e correta. Nenhum bypass detectado.
Ha um gap funcional medium (warning de overflow ausente no `estimateAffected`) e varios pontos
de robustez que devem ser resolvidos antes de F02-E05 consumir estas primitivas em producao.

---

## Resumo

- **Arquivos revisados:** 7 (3 src + 4 test)
- **Criticos:** 0
- **Altos:** 1
- **Medios:** 3
- **Baixos:** 3
- **Veredicto:** CHANGES REQUESTED

---

## Findings

### [HIGH] `estimateAffected.where` aceita SQL arbitrario sem validacao ou aviso — `src/db/preview.ts:44`

**Descricao:**
O parametro `where` e concatenado literalmente no SQL gerado:

```ts
const wherePart = where ? ` WHERE ${where}` : '';
const sql = `SELECT count(*)::bigint AS count FROM ${ref}${wherePart}`;
```

O `pg` driver nao executa multi-statement por padrao (mitigacao parcial), mas um caller
bugado ou malicioso pode passar expressoes como `1=1 UNION SELECT ...` ou subqueries,
transformando o helper de estimativa em um vetor de leitura arbitraria. Mesmo sem injecao
classica, um `where` contendo `(SELECT * FROM pg_shadow)` pode vazar dados sensiveis do
catalogo via erro ou resultado.

O risco e de caller-trust: as decisions.md (D42) documentam que `assertTableExists` valida
a tabela antes de chegar aqui, e o `where` e construido pela tool, nao pelo usuario final
diretamente. Contudo, ha dois problemas:

1. Nao ha contrato documentado no JSDoc de `estimateAffected` estabelecendo que `where` e
   parametro de caller confiavel. Um futuro mantenedor pode passar input de usuario sem
   perceber o risco.
2. Nao ha validacao minima (ex.: rejeitar subqueries via `SELECT`/`(` no inicio).

**Sugestao concreta:**
Adicionar ao JSDoc um aviso explicito:

```ts
/**
 * ...
 * @param where Clausula WHERE sem a palavra-chave WHERE.
 *   ATENCAO: este parametro NAO e sanitizado — deve ser construido pela tool,
 *   nunca interpolado diretamente de input de usuario. Use $N placeholders para valores.
 */
```

Se quiser defense-in-depth, adicionar guard basico que rejeita `where` contendo
subquery (`/\bSELECT\b/i`), embora o limite de responsabilidade seja do caller.

---

### [MEDIUM] Warning de overflow ausente em `estimateAffected` — `src/db/preview.ts:47`

**Descricao:**
O spec §3 define explicitamente: `count(*)::bigint` -> `Number()` "com warning se
>Number.MAX_SAFE_INTEGER, reusando padrao da pool.ts". O codigo nao implementa este warning:

```ts
return Number(result.rows[0]!.count);
```

Para tabelas acima de 9007199254740991 linhas, `Number()` retorna valor impreciso sem
qualquer indicacao para o caller. Embora improvavel em ambientes dev/local, o contrato
documentado no spec nao esta cumprido, e F02-E05 vai propagar este valor diretamente
para o campo `estimatedRows` do `DryRunResult`.

**Sugestao concreta:**
```ts
const raw = result.rows[0]!.count;
const n = Number(raw);
if (n > Number.MAX_SAFE_INTEGER) {
  // log via stderr (padrao do projeto) ou throw — decisao de F02-E05
  // por ora, documentar o limite e retornar o valor truncado
  process.stderr.write(JSON.stringify({
    level: 'warn',
    msg: 'estimateAffected: count excede MAX_SAFE_INTEGER, valor pode ser impreciso',
    raw: String(raw),
  }) + '\n');
}
return n;
```

---

### [MEDIUM] `previewPlan` — parse via `Object.values(rows[0])[0]` e fragil se Postgres adicionar coluna adicional antes de `QUERY PLAN` — `src/db/preview.ts:27`

**Descricao:**
```ts
return Object.values(result.rows[0]!)[0] as object;
```

`EXPLAIN (FORMAT JSON)` retorna atualmente uma unica coluna chamada `QUERY PLAN`.
O codigo pega `Object.values(...)[0]` — o primeiro valor — em vez de acessar pela chave
conhecida `result.rows[0]!['QUERY PLAN']`. Embora o comportamento atual seja correto,
ha dois riscos:

1. Se o driver `pg` retornar as colunas em ordem diferente da definicao (nao documentado
   como garantido pela spec do driver), o parse silenciosamente retorna dado errado.
2. Se uma versao futura do Postgres acrescentar metadado antes de `QUERY PLAN`
   (altamente improvavel mas tecnicamente possivel), o resultado e incorreto sem erro.

O acesso pela chave nominada e mais robusto e autodocumentado.

**Sugestao concreta:**
```ts
const row = result.rows[0]!;
const plan = row['QUERY PLAN'];
if (plan === undefined) {
  throw new Error('previewPlan: resposta inesperada do EXPLAIN — coluna "QUERY PLAN" ausente');
}
return plan as object;
```

---

### [MEDIUM] `withDryRun` nao valida `confirm` em runtime — `src/db/dry-run.ts:35`

**Descricao:**
O dispatch usa `if (!args.confirm)` — qualquer valor falsy vai para preview, qualquer
truthy vai para execute. Em TypeScript strict, `confirm` e `boolean`, o que e suficiente
em compilacao. Porem, o servidor MCP recebe input via JSON do cliente, e se o caller
(tool handler) nao usar Zod antes de passar para `withDryRun`, um `confirm: 'true'`
(string) ou `confirm: 1` (number) em runtime vai para execute sem validacao.

As decisions.md (D45, final de "Decisoes deferidas") documentam: "Validacao de `confirm`
strings invalidas — Zod no caller faz isso". O risco e aceitavel se F02-E05 garantir
validacao Zod antes de chamar `withDryRun`. Contudo, `withDryRun` nao documenta essa
pre-condicao.

**Sugestao concreta (nao bloqueante para este modulo, mas deve ser garantida em F02-E05):**
Adicionar guard ou nota no JSDoc:

```ts
/**
 * ...
 * Pre-condicao: `args.confirm` DEVE ser `boolean` primitivo.
 * O caller (tool handler) e responsavel por validar via Zod antes de invocar.
 */
```

Se quiser defense-in-depth no proprio helper (sem Zod):

```ts
if (typeof args.confirm !== 'boolean') {
  throw new TypeError(`withDryRun: confirm deve ser boolean, recebido ${typeof args.confirm}`);
}
```

---

### [LOW] `dry-run-e2e.test.ts` — Test #6 nao prova erro real de banco — `tests/integration/db/dry-run-e2e.test.ts:187`

**Descricao:**
O Test #6 ("erro em execute propaga sem swallowing") lanca o erro *antes* de chamar
`query()`. O statement nunca chega ao Postgres. O teste prova propagacao de erro de
aplicacao, mas nao prova comportamento quando Postgres retorna erro (ex.: constraint
violation durante um INSERT real). A prova de "estado consistente apos erro de DB" fica
em aberto.

Isso e aceitavel dado que a atomicidade e garantia do Postgres para statements unitarios
(D41), mas ha um gap de cobertura do comportamento real de erro end-to-end.

**Sugestao (nao bloqueante):** Adicionar um Test #7 que tenta INSERT violando PRIMARY KEY
(`id = 1` quando ja existe `id = 1`) e verifica que o erro propaga e o count permanece
consistente.

---

### [LOW] Testes de `identifier.test.ts` nao cobrem NUL byte sozinho nem no inicio — `tests/unit/identifier.test.ts:17`

**Descricao:**
O teste existente cobre `'foo\0bar'` (NUL no meio). Faltam:
- `'\0'` (NUL byte sozinho — deve rejeitar)
- `'\0abc'` (NUL no inicio — deve rejeitar)
- `'abc\0'` (NUL no fim — deve rejeitar)

Estes sao edge cases da regra de validacao de D45 que nao estao exercitados.
A cobertura reportada e 100% (statements/branches), mas a cobertura de *valores de entrada*
tem gaps.

**Sugestao:** Adicionar 3 casos parametrizados ou individuais.

---

### [LOW] `escapeIdent` aceita string com apenas espacos — `src/db/identifier.ts:14` / `tests/unit/identifier.test.ts`

**Descricao:**
`escapeIdent('   ')` retorna `'"   "'` sem erro. Em Postgres, `"   "` e um identifier
valido (quoted whitespace). O comportamento e correto pelo padrao SQL, mas pode esconder
bugs de caller que passa schema/table vazios apos `.trim()` esquecido. A spec D45 nao
menciona este caso.

**Sugestao (nao bloqueante):** Documentar explicitamente no JSDoc que strings compostas
apenas de espacos sao aceitas, ou adicionar validacao `s.trim() === ''` se o projeto
decidir ser mais restritivo. Adicionar um test documentando o comportamento atual.

---

## Pontos positivos

- **Invariante critica totalmente provada:** `withDryRun` com `confirm: false` nunca
  chama `execute`, verificado por spy em unit tests E por contagem real de rows em
  Postgres (Tests #1 e #3). Este e o requisito mais importante da fase e esta impecavel.

- **`build()` chamado exatamente uma vez:** o mesmo objeto `{sql, params}` e passado
  para `preview` ou `execute` — nunca reconstruido. Elimina drift de SQL entre preview
  e execute. Corretamente testado em unit (spy) e E2E (contador manual).

- **`EXPLAIN (FORMAT JSON)` e nao `EXPLAIN ANALYZE`:** a prohibicao critica de §7 esta
  cumprida. O teste de performance (`pg_sleep(10)` retorna em <100ms) e prova elegante
  que o plano nao executa a query.

- **Separacao `identifier.ts`:** `escapeIdent` e `escapeQualifiedRef` sao funções puras
  e testadas com 100% de cobertura. A composicao em `escapeQualifiedRef` e correta e
  reutilizavel por todos os modulos do projeto.

- **`listAffectedDependencies` totalmente parametrizado:** `$1/$2` para schema/table,
  sem concat de identificadores no SQL de catalogo. Correto e seguro.

- **Discriminated union `mode`:** o type `DryRunResult<T>` com `mode: 'preview' |
  'executed'` permite narrowing correto em TypeScript. Caller nunca acessa campo errado.

- **Sem transacao implicita (D41):** `withDryRun` e puro dispatch — nao cria, nao abre,
  nao fecha conexao ou transacao. Correto e testavel de forma isolada.

- **Cobertura 100% nos 3 modulos novos:** sem lacunas de branches ou statements.

- **Erros propagam sem swallowing:** tanto `preview` (unit test) quanto `execute` (unit
  + E2E) propagam errors normalmente — nao ha `catch` silencioso em lugar algum.

---

## Recomendacoes nao-bloqueantes

1. **Documentar o contrato de `where` em `estimateAffected`** (ver finding HIGH acima):
   mesmo que a responsabilidade seja do caller, um comentario de 2 linhas reduz risco
   de regressao em F02-E05 e F03.

2. **Acessar `QUERY PLAN` por nome** em `previewPlan` (ver finding MEDIUM): tornaria o
   parse autodocumentado e mais defensivo sem custo de performance.

3. **F02-E05 deve garantir validacao Zod de `confirm` antes de chamar `withDryRun`:**
   o risco de runtime com `confirm: 'true'` e real em contexto MCP. A gate de validacao
   deve estar na tool handler, nao no framework.

4. **Adicionar Test #7 em `dry-run-e2e`** para erro real de Postgres (constraint
   violation): amplia a prova de propriedade de "estado consistente" para alem do caso
   de erro de aplicacao.

5. **Cobertura de `estimateAffected` com `where` contendo subquery (leitura):** um
   integration test documentando que `where = "(SELECT 1)"` e aceito sem erro seria util
   para documentar o limite da responsabilidade do helper vs caller.
