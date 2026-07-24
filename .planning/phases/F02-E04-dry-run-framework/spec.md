# spec.md — F02-E04 Dry-Run Framework

**Phase slug:** `F02-E04-dry-run-framework`
**Foco:** abstracao `withDryRun` + preview helpers reutilizaveis por **todas** as tools de mutacao (DML em F02-E05; DDL em F03)
**Features cobertas:** FT11 (contrato `confirm: boolean`), FT12 (preview helpers)
**Entrada:** F01 completo (server + pool + 6 read-only tools)
**Saida esperada:** `withDryRun`, `previewPlan`, `estimateAffected`, `listAffectedDependencies`, `escapeIdent` exportados; **integration tests reais demonstrando que dry-run nao muta e execute muta** (requisito explicito do usuario: "quero que teste real")

---

## 1. Persona

Engenheiro TypeScript senior + DBA Postgres familiarizado com:
- Diferenca entre `EXPLAIN` (planeja, nao executa) e `EXPLAIN ANALYZE` (executa) — D27 da F01-E01
- `information_schema.referential_constraints` para descobrir FKs apontando para uma tabela
- Padrao de testes "real before/after" com Testcontainers — sem mocks no caminho critico
- Identifier escaping (`"name"` com escape `""`) seguindo o padrao SQL

Stack inalterada (Node 20+, TS strict, Vitest, Testcontainers). Skills ativas: nenhuma alem do que ja esta em `.planning/context/`.

---

## 2. Objective

Entregar a **base reutilizavel** de mutacao segura em 3 entregaveis verificaveis com Postgres real:

1. `withDryRun({ confirm, build, preview, execute })` decide entre 2 caminhos: sem `confirm` -> chama `preview()`, retorna `mode: 'preview'`; com `confirm: true` -> chama `execute(sql, params)`, retorna `mode: 'executed'`. **Test real:** chamar via INSERT contra Postgres em Testcontainer; verificar via `SELECT count(*)` que dry-run NAO inseriu e execute INSERIU.
2. `estimateAffected(schema, table, where, params)` retorna numero correto de rows que casam com WHERE — verificavel contra dados conhecidos.
3. `listAffectedDependencies(schema, table)` retorna FKs apontando para a tabela — verificavel criando schema com cascade real.

---

## 3. Inputs

### Entidades adicionadas
| Nome | Local | Responsabilidade |
|---|---|---|
| `withDryRun<T>` | `src/db/dry-run.ts` (new) | Abstracao do contrato `confirm: boolean`; dispatch para preview ou execute baseado no flag |
| `previewPlan` | `src/db/preview.ts` (new) | `(sql: string, params: ReadonlyArray<unknown>) => Promise<object>` — wrappa SQL em `EXPLAIN (FORMAT JSON)` e retorna o plan JSON |
| `estimateAffected` | `src/db/preview.ts` | `(schema: string, table: string, where: string, params: ReadonlyArray<unknown>) => Promise<number>` — executa `SELECT count(*)::bigint FROM <ref> WHERE <where>` |
| `listAffectedDependencies` | `src/db/preview.ts` | `(schema: string, table: string) => Promise<Array<{ schema, table, constraintName }>>` — lista FKs em outras tabelas apontando para esta |
| `escapeIdent` | `src/db/identifier.ts` (new) | `(s: string) => string` — escapa identifier para `"nome"` com `""` para aspas duplas internas |

### Types
```ts
type DryRunResult<T> =
  | { mode: 'preview'; sql: string; estimatedRows: number; plan?: object; warnings: string[] }
  | { mode: 'executed'; sql: string; affectedRows: number; durationMs: number; result?: T };

type DryRunArgs<T> = {
  confirm: boolean;
  build: () => { sql: string; params: ReadonlyArray<unknown> };
  preview: (build: { sql: string; params: ReadonlyArray<unknown> }) => Promise<{
    estimatedRows: number;
    plan?: object;
    warnings?: string[];
  }>;
  execute: (sql: string, params: ReadonlyArray<unknown>) => Promise<{
    result?: T;
    affectedRows: number;
  }>;
};
```

### Regras
- **`withDryRun` NAO abre transacao** — cada tool de mutacao executa um unico statement (atomico em Postgres). Se F03 precisar de multi-statement (`alter_table` com varias acoes), revisita
- Em modo preview, `execute` **nunca** e chamado — garantia critica (teste verifica)
- `escapeIdent` rejeita strings com `\0` ou que comecem com digito (heuristica defensiva); double-quote duplica internas
- `estimateAffected` usa `count(*)::bigint` -> `Number()` (com warning se >MAX_SAFE_INTEGER, reusando padrao da pool.ts)
- `previewPlan` quando o SQL ja comeca com `EXPLAIN` retorna erro claro (caller deve passar SQL "raw" sem EXPLAIN)
- Identifiers nunca concatenados sem `escapeIdent` — caller usa helper

---

## 4. Output Format

### Estrutura adicionada
```
src/
└── db/
    ├── identifier.ts      # NEW: escapeIdent
    ├── dry-run.ts         # NEW: withDryRun + types DryRunResult/DryRunArgs
    └── preview.ts         # NEW: previewPlan + estimateAffected + listAffectedDependencies

tests/
├── unit/
│   ├── identifier.test.ts # NEW
│   └── dry-run.test.ts    # NEW (unit: mocked preview/execute)
└── integration/
    └── db/
        ├── preview.test.ts # NEW (real DB: COUNT, EXPLAIN, FK lookup)
        └── dry-run-e2e.test.ts # NEW: TESTE REAL — INSERT via framework, before/after counts
```

### Convencoes (heranca)
- ESM `.js` em imports
- camelCase em output
- Sem default exports

---

## 5. Quality Criteria

### Build & lint
- [ ] `npm run typecheck` zero erros
- [ ] `npm run lint` zero warnings

### Testes — **com enfase em testes REAIS** (requisito explicito)
- [ ] `npm run test:unit` verde — `identifier.test.ts` (escapeIdent edge cases) + `dry-run.test.ts` (modos preview/executed, mocked I/O para testar a logica de dispatch)
- [ ] `npm run test:integration` verde com Postgres real:
  - [ ] `preview.test.ts` — `previewPlan` retorna JSON plan valido (verificar shape: array com objeto `Plan`); `estimateAffected` retorna `2` quando ha 2 rows matching e `0` quando nenhum; `listAffectedDependencies` retorna FK quando outra tabela tem FK apontando para esta
  - [ ] **`dry-run-e2e.test.ts`** (test critico do usuario):
    1. `beforeEach`: criar tabela `t (id serial PRIMARY KEY, name text)` vazia
    2. Chamar `withDryRun({ confirm: false, build: () => ({sql:'INSERT INTO t(name) VALUES($1)', params:['alice']}), preview: ..., execute: ... })` -> verificar via `SELECT count(*) FROM t` que retorna **0** (NADA foi inserido); verificar que `result.mode === 'preview'`
    3. Chamar mesma coisa com `confirm: true` -> verificar count = **1**; result.mode = 'executed', affectedRows = 1
    4. Chamar `withDryRun` com `confirm: false` numa DELETE; depois com `confirm: true`; verificar contagens
    5. Edge case: `execute` que lanca erro propaga (sem swallowing); estado do DB nao fica corrompido (atomic statement)

### Cobertura
- [ ] `src/db/dry-run.ts` >=90% (logica simples; baixa tolerancia)
- [ ] `src/db/preview.ts` >=85%
- [ ] `src/db/identifier.ts` 100% (trivial)
- [ ] Cobertura combinada do projeto >=72% (mantem patamar de F01; nao regredir)

---

## 6. Stop Conditions (minimo 5)

1. **Test de `dry-run-e2e` falha (preview mode insere rows)** — STOP imediato. Significa que o contrato esta quebrado; rever `withDryRun` dispatch.
2. **`previewPlan` retorna `[]` ou shape inesperado** — verificar versao Postgres (parse de `EXPLAIN (FORMAT JSON)`); Postgres 13+ deve retornar array com `[{Plan: {...}}]`.
3. **`estimateAffected` retorna `string` em vez de `number`** — bug de cast `::bigint` interagindo com type parser. Recheck `pool.ts setTypeParser(20, Number)` esta ativo.
4. **`escapeIdent` deixa passar identifier perigoso** — qualquer unit test que prove leak de `"` ou `\0` quebra a regra; parar.
5. **`listAffectedDependencies` nao detecta FK quando deveria** — provavelmente JOIN errado entre `referential_constraints` e `key_column_usage`; rever query.
6. **Erro em `execute` deixa transacao aberta** — nao temos transacao explicita; mas se houver leak de client do pool, parar e investigar.

---

## 7. Prohibitions

### Especificas a F02-E04
- ❌ **Chamar `execute` em modo preview** — invariante critica, com test que prova
- ❌ Concatenar `schema`/`table` em SQL sem `escapeIdent`
- ❌ Abrir transacao implicita em `withDryRun` — cada tool decide
- ❌ Usar `EXPLAIN ANALYZE` no preview (ANALYZE executa a query — quebra dry-run)
- ❌ Re-construir SQL em `execute` (passa o mesmo `sql` que veio do `build`)

### Globais (heranca)
- ❌ `console.log`, default exports, ler `.env`, vazar `DATABASE_URL`, concat de SQL sem params

---

## 8. Definition of Done

```bash
npm ci
npm run typecheck                                # zero
npm run lint                                     # zero

npm run test:unit                                # verde

PG_VERSION=16 npm run test:integration           # verde — incluindo dry-run-e2e
# expect: dry-run-e2e prova before-count=0, after-preview-count=0, after-execute-count=1

npm run test:coverage                            # >=72% global; dry-run.ts >=90%; preview.ts >=85%
```

**Definition of "test real" (requisito do usuario):**
- Existe ao menos 1 test em `tests/integration/db/dry-run-e2e.test.ts` que:
  - Conta rows ANTES de chamar `withDryRun` (via `SELECT count(*)`)
  - Chama `withDryRun` com `confirm: false` passando um `execute` que INSERIRIA
  - Conta rows DEPOIS — **deve ser igual ao antes** (zero side effect)
  - Repete com `confirm: true` — conta DEPOIS deve refletir a mutacao
  - Idem para DELETE / UPDATE no mesmo test
- Test e parametrizavel para correr contra Postgres 16 (default; F04 amplia para 13/14/15)
- Falha do test e considerada "STOP condition #1" e bloqueia execucao seguinte

---

## Notas

- F02-E04 entrega **apenas o framework** — nenhuma tool MCP nova e registrada nesta fase. O barrel `src/tools/index.ts` segue com 6 tools.
- F02-E05 (proxima fase) consome essas primitivas para construir `insert_row`, `update_rows`, `delete_rows`.
- F03 (DDL) tambem usa as primitivas — em particular `listAffectedDependencies` para `drop_table` preview.
