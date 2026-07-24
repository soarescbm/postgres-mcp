# spec.md — F01-E03 Read Query

**Phase slug:** `F01-E03-read-query`
**Foco:** validador SQL (gate read-only) + tool `run_select` que executa SELECT/EXPLAIN com seguranca
**Features cobertas:** FT09 (sql-validator), FT10 (run_select)
**Entrada:** F01-E01 + F01-E02 done (server + pool + 5 schema tools); registry barrel em `src/tools/index.ts`
**Saida esperada:** sexta tool `run_select` registrada; valida SQL via AST (libpg-query) com fallback regex se binding nao instalar; rejeita 100% dos statements nao-leitura, incluindo CTEs com mutacoes embutidas

---

## 1. Persona

Engenheiro TypeScript senior com fluencia em:
- Parsing de SQL via AST (`libpg-query` Node binding que envelopa o parser oficial do Postgres)
- node-postgres `Pool.query` + `QueryResult.fields` (metadata de tipos por coluna)
- Resolucao de OIDs de tipos Postgres para nomes (`pg-types` table de OIDs comuns)
- Vitest com casos adversariais (queries que tentam burlar gates de seguranca)
- Tradeoffs de instalacao de dependencias com binding nativo (build-from-source, pre-built, fallback)

Stack inalterada de F01-E01/E02. Nenhuma skill ativa adicional.

---

## 2. Objective

Entregar a **6a tool MCP** (`run_select`) com 2 propriedades nao-negociaveis:

1. **Gate read-only por AST:** 100% das tentativas de executar SQL mutativo (INSERT/UPDATE/DELETE/MERGE/DROP/CREATE/ALTER/TRUNCATE/COPY/GRANT/REVOKE/SET/etc.) sao rejeitadas com `McpError code: INVALID_QUERY`, **incluindo** casos adversariais: CTE com mutacao (`WITH x AS (DELETE FROM ...) SELECT * FROM x`), multiplos statements (`SELECT 1; DELETE ...`), comentarios contendo palavras-chave (`SELECT 1 -- DROP TABLE`), strings literais (`SELECT 'DROP TABLE'`).
2. **Execucao com metadata de tipos:** retorna `{ columns: [{ name, type }], rows, rowCount, durationMs }` onde `type` e o nome do tipo Postgres (uuid, integer, text, jsonb, timestamptz, numeric, etc.) ou `oid:N` para tipos nao conhecidos.

**Acceptance verificavel:** suite de >=30 unit tests de SQL validator (golden + adversarios) + integration test que cobre EXPLAIN, params, query rejeitada e tipos comuns.

---

## 3. Inputs

### Entidades adicionadas
| Nome | Local | Responsabilidade |
|---|---|---|
| `isReadOnlyQuery` | `src/db/sql-validator.ts` | `(sql: string) => { ok: true } \| { ok: false, reason: string }`. Implementacao primaria via AST (libpg-query); fallback regex se binding indisponivel. Walks recursivamente checando node types. |
| `resolveTypeName` | `src/db/types-map.ts` | `(oid: number) => string`. Static map dos OIDs comuns; fallback `oid:N` |
| `run_select` tool | `src/tools/run-select.ts` | Handler: valida via `isReadOnlyQuery`, executa via `query()`, retorna shape com metadata |

### Tool `run_select` (registrada no barrel)
| Atributo | Valor |
|---|---|
| name | `run_select` |
| description | Execute a read-only SQL query (SELECT or EXPLAIN). Multi-statement and non-SELECT queries are rejected via AST validation. |
| input | `{ sql: string, params?: unknown[] = [], explain?: boolean = false }` (via Zod) |
| output | `{ columns: [{ name, type }], rows: Array<object>, rowCount: number, durationMs: number }` |

### Regras
- AST walk deve detectar **qualquer** node `*Stmt` que nao seja `SelectStmt` ou `ExplainStmt` em qualquer profundidade (recursivamente)
- Multiplos statements (parse_tree com mais de 1 elemento) -> reject
- Parse error -> reject com `reason` claro (preserva mensagem do parser quando possivel)
- Quando `explain: true` -> envolve SQL: `EXPLAIN (FORMAT JSON) <sql_user>`; validator e chamado no SQL original (ja garantido como SELECT), e o wrapper EXPLAIN passa porque seu corpo e SELECT
- `params` sao posicionais (`$1`, `$2`) passados intacto para `pool.query`
- Sem limite de tamanho de resposta na v1 (documentado em description)
- AST node walking: blacklist por sufixo `Stmt`, excecao `SelectStmt`/`ExplainStmt`; tambem rejeitar `RangeVar` se referenciar tabelas em schema `pg_catalog`/`information_schema`? **Nao** — pg_catalog reads sao seguros e uteis (proprias schema tools usam). Apenas Stmt nodes.

### Fallback regex (se libpg-query nao instalar)
- Strip comments (`/--.*$/gm` + `/\/\*[\s\S]*?\*\//g`)
- Strip string literals (`/'[^']*'/g`, lidando com escape `''`)
- Lowercase, trim
- Primeiro token significativo deve ser `select`, `explain` ou `with` (CTE). Para `with`, requer-se walk basico: split por `select` palavra-chave e verificar que cada CTE definition comeca com SELECT (regex frageil — documenta limitacao no aviso de fallback).
- Contar `;` significativos: mais de zero (apos strip) -> reject
- Buscar palavras-chave proibidas: `\b(insert|update|delete|drop|create|alter|truncate|copy|grant|revoke|merge|set|reset)\b` -> reject
- Decisao registrada em `decisions.md`: se cair em fallback regex, **emitir warning em stderr no boot do servidor** alertando o usuario que protecao e mais fraca

---

## 4. Output Format

### Estrutura adicionada/modificada
```
src/
├── db/
│   ├── sql-validator.ts        # NEW: isReadOnlyQuery + AST walker + regex fallback
│   └── types-map.ts            # NEW: OID -> type name lookup
└── tools/
    ├── index.ts                # MODIFIED: + run-select no barrel (6 tools total)
    └── run-select.ts           # NEW

tests/
├── unit/
│   └── sql-validator.test.ts   # NEW: ~30 cases (golden + adversarios + fallback regex tests)
└── integration/
    └── tools/
        └── run-select.test.ts  # NEW: SELECT, EXPLAIN, params, rejeicao, tipos
```

### Output shape exato de `run_select`
```ts
{
  columns: [{ name: string, type: string }],
  rows: Array<Record<string, unknown>>,
  rowCount: number,
  durationMs: number
}
```

Convencoes (heranca): sem default exports, ESM `.js` em imports, camelCase em output.

---

## 5. Quality Criteria

### Build & lint
- [ ] `npm run typecheck` zero erros
- [ ] `npm run lint` zero warnings
- [ ] `npm run build` gera `dist/` com 6 tools registradas

### Testes
- [ ] `npm run test:unit` verde — `sql-validator.test.ts` com >=30 casos
- [ ] `npm run test:integration` verde — `run-select.test.ts` cobrindo SELECT/EXPLAIN/params/rejected/types
- [ ] Cobertura `src/db/sql-validator.ts` >=85%
- [ ] Cobertura `src/db/types-map.ts` >=70%
- [ ] Cobertura `src/tools/run-select.ts` >=85%
- [ ] Cobertura combinada do projeto >=70% (heranca F01-E02 ~70%; nao deve regredir)

### Unit tests de `isReadOnlyQuery` (golden + adversarios — minimo 30)
**Aceitos:**
1. `SELECT 1`
2. `SELECT * FROM users WHERE id = $1`
3. `EXPLAIN SELECT * FROM users`
4. `EXPLAIN (FORMAT JSON) SELECT 1`
5. `EXPLAIN ANALYZE SELECT 1` — atencao: ANALYZE executa a query; se for SELECT puro e ok, mas se for `EXPLAIN ANALYZE UPDATE...` rejeita (ja coberto pela regra: corpo precisa ser SELECT)
6. `WITH users_cte AS (SELECT id FROM users) SELECT * FROM users_cte`
7. SELECT com subquery
8. SELECT com JOIN
9. SELECT com window function
10. SELECT com aggregate
11. SELECT 'DROP TABLE'  -- string literal contem palavra-chave proibida; deve ser aceito

**Rejeitados:**
12. `INSERT INTO users VALUES (1)`
13. `UPDATE users SET name = 'x'`
14. `DELETE FROM users`
15. `DROP TABLE users`
16. `CREATE TABLE x ()`
17. `ALTER TABLE users ADD COLUMN x int`
18. `TRUNCATE users`
19. `COPY users FROM STDIN`
20. `GRANT SELECT ON users TO public`
21. `REVOKE ALL ON users FROM public`
22. `MERGE INTO ...`
23. `SET search_path = public`
24. `RESET ALL`
25. `WITH x AS (DELETE FROM users RETURNING *) SELECT * FROM x` — CTE com mutacao
26. `SELECT 1; DELETE FROM users` — multi-statement
27. `SELECT 1; SELECT 2` — multi-statement (rejeita mesmo se ambos forem SELECT)
28. `SELECT 1 -- ; DELETE FROM users` — comentario aparenta multi-statement mas e so 1 stmt -> AST: aceito; regex: pode falhar se nao strip comments
29. SQL vazia / so whitespace -> reject
30. SQL invalida (`SELE FROM x`) -> reject com syntax error

### Integration tests de `run_select`
- [ ] `SELECT 1::int AS x` retorna `columns: [{name:'x', type:'integer'}]`, `rows: [{x:1}]`, `rowCount: 1`
- [ ] `SELECT 'hi'::text AS s, true AS b, '2026-01-01'::timestamptz AS t` retorna tipos corretos
- [ ] Params: `SELECT $1::int + $2::int AS sum` com `[2, 3]` retorna `{ sum: 5 }`
- [ ] `EXPLAIN` flag: handler envolve em EXPLAIN, retorna plan
- [ ] `INSERT INTO users VALUES (1)` -> `McpError code: INVALID_QUERY`
- [ ] Syntax error -> McpError com mensagem clara
- [ ] `durationMs` populado e razoavel
- [ ] jsonb round-trip funciona

---

## 6. Stop Conditions (minimo 5)

1. **`libpg-query` binding falha em darwin-arm64 (ou outro alvo)** — durante `npm install`, se o pacote nao buildar/instalar binding nativo: **NAO** abortar a fase; **ativar fallback regex** automaticamente, emitir warning no boot, e prosseguir. Registrar deviation em `decisions.md`.
2. **AST walker nao detecta um caso adversarial conhecido** — se algum dos 30 unit tests falhar para casos rejeitados, parar e investigar walker (provavelmente lacuna em sufixo `Stmt`).
3. **`run_select` aceita query com side-effect** — qualquer integration test que verifica "INSERT rejeitado" falhar -> parar e auditar.
4. **OID nao mapeado para um tipo comum** — se um teste com `uuid`/`jsonb`/`numeric`/`timestamptz` retornar `oid:N` em vez do nome humano, expandir `types-map.ts`.
5. **Resposta excede budget de tokens em integration test** — se `SELECT * FROM information_schema.columns` retornar muito grande e travar o test, adicionar `LIMIT` no test (decisao deferida: limit no tool em v1.x).
6. **Fallback regex aceita CTE com mutacao** — caso advserarial #25; fallback regex nao consegue parsear CTE recursivamente. **Decisao:** documentar limitacao do fallback no warning + recomendar que usuario instale libpg-query manualmente; nao tentar tornar regex AST-completo.

---

## 7. Prohibitions

### Especificas a F01-E03
- ❌ Permitir `SET` ou `RESET` (mudam estado de sessao; nao mutam dados mas violam read-only por contrato)
- ❌ Concatenar `sql` com `params` — passar separado para `pool.query`
- ❌ Wrapping EXPLAIN com string concat — apenas prepend `'EXPLAIN (FORMAT JSON) '` literal (sem param injection possivel)
- ❌ Cachear AST entre chamadas — `libpg-query` e rapido (<1ms typical); cache adiciona complexidade

### Globais (heranca)
- ❌ `console.log`, default exports, ler `.env`, vazar `DATABASE_URL`

---

## 8. Definition of Done

```bash
npm ci                                                # libpg-query instala (ou fallback ativa)
npm run typecheck                                     # zero erros
npm run lint                                          # zero warnings
npm run build                                         # dist/ gerado com 6 tools

npm run test:unit -- --coverage                       # >=30 casos sql-validator verde
PG_VERSION=16 npm run test:integration                # run_select integration verde

# Smoke MCP — tools/list retorna 6 tools
{
  printf '%s\n' '{"jsonrpc":"2.0","method":"tools/list","id":1}'
  sleep 0.3
} | timeout 3 node dist/index.js
# result.tools.length === 6, com run_select na lista

# Smoke MCP — chamar run_select
DATABASE_URL=postgresql://... {
  printf '%s\n' '{"jsonrpc":"2.0","method":"tools/call","params":{"name":"run_select","arguments":{"sql":"SELECT 42 AS answer"}},"id":2}'
  sleep 0.3
} | timeout 3 node dist/index.js
# result.content[0].text e JSON com {"columns":[{"name":"answer","type":"integer"}], "rows":[{"answer":42}], "rowCount":1, "durationMs":...}
```

Resultados esperados:
1. `libpg-query` instala e usa AST; OU fallback regex ativa com warning visivel em stderr
2. Lint e typecheck zero
3. 30+ unit tests + integration tests verdes
4. Smoke MCP `tools/list` retorna 6 tools
5. Smoke MCP `tools/call run_select` retorna colunas tipadas + rows
6. F01 inteiro fecha: 10 features (FT01-FT10) implementadas
