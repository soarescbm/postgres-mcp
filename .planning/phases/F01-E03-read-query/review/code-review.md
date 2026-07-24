# Code Review — F01-E03 Read Query

## Veredicto

**APPROVED**

O gate de segurança read-only está sólido na operação normal (AST via libpg-query WASM). Há uma lacuna documentável no fallback regex (`SELECT INTO`), mas o impacto é restrito ao modo degradado, o alvo é dev/local, e a biblioteca WASM elimina o principal risco de instalação que motivava o fallback. Nenhum bypass é possível com o parser ativo.

---

## Resumo

- **Arquivos revisados:** 8 (5 src + 3 tests)
- **Findings:** 0 criticos, 1 alto, 2 medios, 2 baixos
- **Cobertura de testes:** 44 unit cases em sql-validator (spec pedia >=30) + 8 integration cases (spec pedia >=6)

---

## Findings

### [ALTO] Fallback regex aceita `SELECT INTO` — `src/db/sql-validator.ts:88-114`

**Descricao:**

`SELECT * INTO new_table FROM old_table` (sintaxe Postgres para criar tabela a partir de SELECT) passa pelo fallback regex sem rejeicao:

1. Primeiro token e `select` — passa o check de primeiro token (linha 106)
2. `into` nao consta em `FORBIDDEN_KEYWORDS` (linha 89) — passa o keyword scan
3. Resultado: `validateViaRegex` retorna `{ ok: true }`

No modo AST (operacao normal), o parser gera `CreateTableAsStmt`, que é rejeitado imediatamente pelo walker de blacklist (D31). O bypass so existe no caminho de fallback.

**Por que e alto e nao critico:**

- O fallback so ativa se `libpg-query` falhar ao carregar. Com WASM (descoberta do execution summary — D30), a biblioteca funciona em qualquer arquitetura sem build nativo, tornando o fallback um caminho raro.
- O alvo declarado e dev/local (CLAUDE.md secao 3).
- A spec (secao 6, Stop Condition 6) documenta que o fallback "nao consegue parsear CTE recursivamente" como limitacao conhecida — mas `SELECT INTO` nao esta listado, o que e uma lacuna de documentacao.

**Sugestao de correcao:**

Adicionar `\binto\b` ao `FORBIDDEN_KEYWORDS` e ao aviso de boot:

```ts
// src/db/sql-validator.ts, linha 89
const FORBIDDEN_KEYWORDS =
  /\b(insert|update|delete|into|drop|create|alter|truncate|copy|grant|revoke|merge|set|reset)\b/;
```

Adicionar caso ao warning de fallback (linha 25) e ao `decisions.md` D29. Adicionar test case em `validateViaRegex`:

```ts
it('rejects SELECT INTO', () => {
  expect(validateViaRegex('SELECT * INTO new_table FROM old_table').ok).toBe(false);
});
```

**Risco residual apos fix:** `\binto\b` rejeita qualquer ocorrencia da palavra `into` no SQL, incluindo usos legitimos como `INSERT INTO` (ja rejeitado por outro motivo), mas tambem `SELECT id INTO STRICT v FROM users` (PL/pgSQL dentro de functions). Em modo fallback, esse falso positivo e aceitavel — o fallback e inerentemente mais conservador.

---

### [MEDIO] Ausencia de testes para `CALL` e `DO` no validador — `tests/unit/sql-validator.test.ts`

**Descricao:**

Os statements `CALL my_proc()` (D31: `CallStmt`) e `DO $$ BEGIN NULL; END $$` (D31: `DoStmt`) sao mencionados na spec (`spec.md` linha 28: "/etc.") como parte do universo "mutativo". Ambos sao corretamente rejeitados pelo codigo:

- **AST:** walker blacklist rejeita `CallStmt` e `DoStmt` (nenhum esta na allowlist)
- **Regex:** primeiro token `call`/`do` nao e `select`/`explain`/`with` — rejeitado pelo check de linha 106

O codigo esta correto, mas nenhum test case cobre esses dois statements. Dado que este e o gate de segurança critico do projeto, a cobertura explicita conta como documentacao executavel.

**Sugestao:** adicionar dois cases ao bloco `rejected` do `it.each` em modo AST e dois cases correspondentes em `validateViaRegex`:

```ts
['CALL my_proc()', 'CallStmt'],
['DO $$ BEGIN NULL; END $$', 'DoStmt'],
```

---

### [MEDIO] Limitacao documentada do fallback regex para `SELECT INTO` ausente do warning em stderr — `src/db/sql-validator.ts:24-29`

**Descricao:**

O warning emitido no boot (quando o fallback ativa) menciona CTEs com mutacao embutida como a limitacao conhecida (alinhado com D29 e Stop Condition 6), mas nao menciona `SELECT INTO`. Um operador que recebe o warning e tenta avaliar o risco operacional nao tem visibilidade dessa lacuna adicional.

**Sugestao:** apos o fix do finding alto acima (adicionar `\binto\b`), este finding se torna irrelevante. Se o fix nao for aplicado, atualizar o texto do warning para incluir `SELECT ... INTO` como limitacao adicional.

---

### [BAIXO] OID 143 (`xml[]`) ausente do `ARRAY_OID_MAP` — `src/db/types-map.ts`

**Descricao:**

O D35 lista os OIDs MUST para o static map. `xml` (142) esta presente em `TYPE_OID_MAP`. O OID de array correspondente, `xml[]` (OID 143), nao esta em `ARRAY_OID_MAP`. Uma query que retorne uma coluna `xml[]` recebera `oid:143` em vez de `xml[]`.

Impacto limitado — xml arrays sao incomuns em workloads dev. Nao e bloqueante.

**Sugestao:**

```ts
// src/db/types-map.ts, ARRAY_OID_MAP
143: 'xml[]',
```

---

### [BAIXO] Ausencia de verificacao de `durationMs >= 0` no integration test — `tests/integration/tools/run-select.test.ts:41`

**Descricao:**

```ts
expect(typeof result.durationMs).toBe('number');
```

A verificacao so confirma que o campo e um `number`. Nao impede que seja `NaN`, `Infinity` ou negativo se `Date.now()` tiver comportamento inesperado. Para um campo de metadata de desempenho, uma assertion mais precisa eleva o valor documentacional do test.

**Sugestao:**

```ts
expect(result.durationMs).toBeGreaterThanOrEqual(0);
expect(Number.isFinite(result.durationMs)).toBe(true);
```

---

## Pontos positivos

- **AST walker e matematicamente correto:** o algoritmo blacklist-by-suffix (`key.endsWith('Stmt') && !ALLOWED_STMT_KEYS.has(key)`) e recursivo em profundidade arbitraria, cobre todos os statements atuais e futuros do Postgres por default-reject (D31). CTE com `DELETE` embutido (caso #25) e rejeitado conforme esperado — verificado com mock de AST no unit test e com Postgres real no integration test.

- **Sem concat SQL em caminho critico:** `params` sao passados como segundo argumento de `pool.query` (parameterized, linha `query.ts:21`). O unico prepend de string e o prefixo literal `EXPLAIN (FORMAT JSON) ` (run-select.ts:28), que nao contem input do usuario — alinhado com a excecao documentada na spec secao 7.

- **Chain de fallback clara:** `ensureModule()` com flag `moduleLoadAttempted` evita re-tentativas infinitas. O warning de boot e emitido exatamente uma vez (`warnedFallbackOnce`). `isReadOnlyQuery` e um wrapper thin sobre `validateViaAst` que automaticamente cai para `validateViaRegex` — a separacao de responsabilidades facilita testes diretos de cada caminho.

- **Regex sem estateful bug:** `FORBIDDEN_KEYWORDS` nao tem flag `/g`, evitando o bug classico de `lastIndex` em chamadas repetidas com `.exec()`. Os outros regexes com `/g` sao usados apenas em `.replace()`, que reseta `lastIndex` implicitamente.

- **Zod + early gate:** validacao de input via Zod antes de qualquer IO; validacao de segurança SQL antes de tocar no pool. Se a query e invalida, nenhuma conexao e alocada.

- **Cobertura excede spec:** 44 unit tests (spec: >=30), 8 integration tests (spec: >=6). Cobertura reportada: `sql-validator.ts` 88.57% (spec: >=85%), `run-select.ts` 100% (spec: >=85%), `types-map.ts` 100% (spec: >=70%).

- **libpg-query WASM elimina risco D29:** a descoberta de que `libpg-query@17.7.3` usa WASM torna o fallback regex um caminho praticamente morto na pratica. O fallback existe como safety net arquitetural, mas o risco de ativacao inadvertida e baixissimo.

---

## Recomendacoes nao-bloqueantes

1. **Adicionar `max` em `z.string().min(1)`** para o campo `sql`: um limite de, por exemplo, 50.000 caracteres previne DoS por query gigantesca no parser WASM. Alinhado com o target dev/local mas defensivo.

2. **Considerar `SELECT FOR UPDATE` na documentacao do tool:** `SELECT ... FOR UPDATE` e tecnicamente uma operacao de locking, mas o Postgres a classifica como `SelectStmt` — portanto o validator aceita e executa. Dado o target dev/local e read-only role recomendada (CLAUDE.md secao 9), nao e um risco critico, mas pode surpreender um usuario. Vale nota no `description` do tool em v1.x.

3. **Adicionar `CALL` e `DO` ao `spec.md` da lista de "rejeitados":** a lista atual (itens 12-30) nao inclui esses dois statements. Atualizar o spec como documentacao viva do gate.
