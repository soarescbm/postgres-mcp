# Code Review — F01-E02 Schema Tools

**Data:** 2026-05-17
**Revisor:** agent-code-reviewer (PWDEV-CODE)
**Escopo:** 5 tools read-only de schema (`list_schemas`, `list_tables`, `list_indexes`, `list_constraints`, `describe_table`) + utilitarios de suporte (`catalog.ts`, `registry.ts`)

---

## Veredicto

**APPROVED** — com recomendacoes nao-bloqueantes.

---

## Resumo

- **Arquivos revisados:** 13 (8 src, 5 tests unit/integration nao contando `catalog.test.ts` de integration)
- **Criticos:** 0
- **Altos:** 0
- **Medios:** 2
- **Baixos:** 3

---

## Findings

### [MEDIO] Indexes com expression columns retornam `columns: []` silenciosamente — `list-indexes.ts:25-31`, `describe-table.ts:174-181`

**Descricao:** Ambas as queries de indexes usam um `INNER JOIN` de `unnest(i.indkey)` contra `pg_attribute` filtrando por `a.attnum = k.attnum`. Em `pg_index.indkey`, o valor `0` sinaliza que a posicao e uma expressao (ex.: `CREATE INDEX ON t (lower(email))`), nao uma coluna direta. O INNER JOIN simplesmente nao encontra nenhuma linha para `attnum = 0`, entao a expressao e silenciosamente omitida do array resultante. Para um index de expressao pura (`indkey = {0}`), o campo `columns` retornara `[]`; para um index parcial de expressao mista (`indkey = {1, 0}`), retornara apenas a coluna normal.

O problema nao foi detectado pelos testes porque nenhum index de expressao esta no fixture.

**Impacto:** Output enganoso — o cliente MCP recebe `columns: []` e nao tem como distinguir "index sem colunas" de "index de expressao". Nao e critico (v1 alvo e dev/local, indexes de expressao sao menos comuns), mas o silencio e a parte preocupante.

**Sugestao de fix:** Adicionar um `WHERE k.attnum > 0` dentro do ARRAY subquery para filtrar explicita e intencionalmente as expressoes, e complementar com um campo opcional `expressionDef` via `pg_get_indexdef(i.indexrelid, k.ord::int, true)`. Alternativa mais simples: adicionar comentario `-- expression columns (attnum=0) are omitted; use pg_get_indexdef for full definition` e registrar como limitacao conhecida no `decisions.md`. Em ambos os casos, o comportamento atual (silencio) e pior do que um `columns` com nota explicita.

---

### [MEDIO] `queryOtherConstraints` em `describe-table.ts` retorna `columns: []` para UNIQUE — `describe-table.ts:141-164`

**Descricao:** A funcao `queryOtherConstraints` passa `columns: []` fixo ao `formatConstraint` para constraints do tipo UNIQUE e CHECK. Para CHECK isso e correto (CHECK nao tem lista de colunas estruturada; a expressao ja esta em `definition`). Para UNIQUE, porem, o dado estruturado existe em `con.conkey` e e util para o cliente. O tipo exportado `Constraint` inclui o campo `columns: string[]`, entao a inconsistencia fica visivel no output: `list_constraints` retorna `columns: ['email']` para o mesmo UNIQUE, enquanto `describe_table.constraints` retorna `columns: []`.

**Impacto:** Inconsistencia de contrato entre `describe_table.constraints` e `list_constraints` para o mesmo objeto UNIQUE. Um cliente que confia em `describe_table` para saber quais colunas o UNIQUE cobre ficara com dado vazio.

Nota: o spec secao 4 define `constraints` de `describe_table` como `Array<{ name, type, definition }>` (sem `columns`), o que pode ter sido a intencao original — mas `formatConstraint` sempre inclui `columns` no retorno, e o tipo `Constraint` tem o campo. A divergencia entre spec, tipo e comportamento merece alinhamento.

**Sugestao de fix — opcao A (preferida):** Extrair `con.conkey` na query de `queryOtherConstraints` (igual ao que `list_constraints` faz) e passar o array de colunas corretamente para UNIQUE. Para CHECK, manter `columns: []`.

**Sugestao de fix — opcao B:** Se a intencao e que `describe_table.constraints` nao exponha `columns`, remover o campo do tipo `Constraint` (criando um `ConstraintWithoutColumns` para `describe_table`) e alinhar o spec. Mais invasivo.

---

### [BAIXO] `assertTableExists` nao reconhece views particionadas (`relkind = 'v'`, `'m'`) — `catalog.ts:91`

**Descricao:** A query filtra `c.relkind IN ('r','p')` — tabelas regulares e particionadas. Isso e intencional para E02 (tools de schema sao voltadas a tabelas), mas o error message diz "Tabela nao encontrada" quando o usuario passa o nome de uma view. Se `describe_table` ou `list_constraints` forem chamados com uma view, o erro `TABLE_NOT_FOUND` sera lancado com a mesma mensagem de uma tabela genuinamente ausente, sem indicar que o objeto existe mas e do tipo errado.

**Sugestao:** Adicionar uma segunda query de fallback quando a primeira retornar zero linhas para checar se o objeto existe como outro `relkind` e, se sim, incluir no erro: `"Tabela nao encontrada: public.my_view (objeto existe mas e do tipo 'view')"`. Ou simplesmente documentar a limitacao em comentario no codigo.

---

### [BAIXO] Unit tests de `formatConstraint` nao cobrem o campo `columns` — `tests/unit/catalog.test.ts:46-80`

**Descricao:** Os testes unitarios de `formatConstraint` verificam o campo `definition` mas nenhum deles verifica que `columns` e preservado corretamente no output (ex.: `columns: ['a', 'b']` entrando deve sair identico). Ha apenas o teste de "drops undefined/null definition" que verifica a ausencia de `definition`. O campo `columns` nunca e assertado nos unit tests.

**Sugestao:** Adicionar um caso: `formatConstraint({ name: 'x', type: 'UNIQUE', columns: ['a', 'b'] })` e checar `result.columns` e `toEqual(['a', 'b'])`.

---

### [BAIXO] `inputSchemaFromZod` nao e testado com schema `nullable()` ou `z.null()` — `tests/unit/registry.test.ts`

**Descricao:** Os 4 testes cobrem os tipos mais simples (`string`, `boolean`, `integer`, `default`), mas nao cobrem `z.string().nullable()` (que e usado em `list-indexes.ts` para o campo `table: z.string().optional().nullable()`). Em `zod-to-json-schema` com `target: 'jsonSchema7'`, nullable pode gerar `{ type: ['string', 'null'] }` ou `{ anyOf: [...] }` dependendo da versao. Se a estrutura mudar em um upgrade de `zod-to-json-schema`, o MCP SDK pode rejeitar o schema sem alerta de teste.

**Sugestao:** Adicionar um teste:
```ts
it('handles nullable string', () => {
  const schema = inputSchemaFromZod(z.object({ table: z.string().nullable() }));
  const prop = (schema.properties as Record<string, unknown>).table;
  expect(prop).toBeDefined();
  // aceitar tanto {type:['string','null']} quanto anyOf
});
```

---

## Pontos positivos

- **Zero concat de SQL com identificadores** — todas as queries usam `WHERE n.nspname = $1 AND c.relname = $2` ou `WHERE con.conrelid = $1::oid`. D18 aplicado com rigor em todos os 5 arquivos.
- **Fix da stop-condition `name[]` bem executado** — cast `a.attname::text` presente em todos os 6 ARRAY subqueries que precisavam (verificado). O summary de execucao documenta a causa e a correcao de forma exemplar.
- **`pg_catalog` exclusivo** — nenhuma query em `information_schema` (a referencia em `list-schemas.ts:19` e apenas um filtro de exclusao de nome, nao uma consulta ao schema). D17 respeitado.
- **`assertTableExists` retorna `oid`** — evita re-lookup nas queries seguintes de `describe_table` e `list_constraints`. D23 implementado corretamente e o oid e reutilizado em todas as 5 sub-queries do `Promise.all`.
- **D27 FK action mapping** — `FK_ACTION_MAP` com todos os 5 valores (`'a'`, `'r'`, `'c'`, `'n'`, `'d'`) e fallback `?? 'NO ACTION'` caso `pg_catalog` retorne valor inesperado. Robusto.
- **`Promise.all` em `describe_table`** — as 5 queries independentes rodam em paralelo, reduzindo latencia percebida de forma elegante.
- **Separacao de responsabilidades clara** — `catalog.ts` e puramente mappers/helpers; cada tool arquivo e focado; `registry.ts` centraliza o contrato `inputSchemaFromZod`. Arquitetura limpa e testavel.
- **Sem `default exports`** — todas as tools exportam `export const tool = ...`. Convencao respeitada.
- **ESM imports com `.js`** — todos os imports relativos incluem a extensao. NodeNext ESM correto.
- **Cobertura exemplar** — 97.95% em `src/tools/`, 98.14% em `src/db/`. Gate de 70% superado com ampla margem.
- **Integration tests cobrem os casos do spec** — PK simples, PK composta, FK CASCADE, FK SET NULL composto, UNIQUE, CHECK, array vazio para schema inexistente, `TABLE_NOT_FOUND` para tabela ausente, latencia com 50 tabelas. Cobertura funcional solida.
- **Mensagem de erro `TABLE_NOT_FOUND` nao vaza stack trace** — `McpError` com `code` estruturado e `message` legivel. D28 do F01-E01 respeitado.

---

## Recomendacoes nao-bloqueantes

1. **Documentar limitacao de expression indexes** no `decisions.md` ou no JSDoc de `queryIndexes` / `list-indexes handler`. O comportamento atual (columns vazio para expressoes) e confuso sem documentacao.

2. **Alinhar o tipo `Constraint` com o contrato de `describe_table`** — ou `describe_table.constraints` deveria popular `columns` para UNIQUE (fix recomendado no finding MED #2), ou o campo deveria ser omitido via tipo mais especifico. A inconsistencia entre `list_constraints` e `describe_table` para o mesmo objeto UNIQUE e o ponto de atrito mais provavel para quem integrar.

3. **Considerar adicionar `WHERE k.attnum > 0` nas ARRAY subqueries de indexes** como documentacao de intencao, mesmo sem expor `expressionDef` agora. Deixa o codigo auto-explicativo sobre o tradeoff.

4. **Latency test com 50 tabelas** (em vez das 200 do spec) — `list-tables.test.ts:71-84`. Funcionalmente valido para o ambiente de test container, mas vale registrar que o gate do spec era 200 tabelas. Nao e bloqueante, mas um comentario `// spec alvo: 200 tabelas; usando 50 por velocidade do container` deixaria a intencao clara.
