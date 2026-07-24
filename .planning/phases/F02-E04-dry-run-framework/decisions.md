# decisions.md — F02-E04 Dry-Run Framework

> Herda D01-D38 (F01-E01/E02/E03). Aqui novas D39-D48 especificas a F02-E04.

## D39 — `withDryRun` API: contrato com 4 closures
- **Opcoes:**
  - (a) callback estilo middleware: `withDryRun(args, next)` — confuso
  - (b) objeto com `build`/`preview`/`execute` + `confirm` flag — explicito
  - (c) classe builder — over-engineered para uma funcao
- **Escolha:** (b) — funcao que recebe `{ confirm, build, preview, execute }` e retorna `Promise<DryRunResult<T>>`
- **Justificativa:** o caller declara TUDO de uma vez (SQL builder, preview helper, execute), e a funcao apenas faz dispatch. Simples + testavel
- **Trade-off:** caller precisa escrever 3 closures (build/preview/execute) — verboso mas explicito
- **Reversivel:** sim (refactor mecanico)

## D40 — Preview e execute sao SEPARADOS (closures independentes)
- **Opcoes:**
  - (a) preview = execute em transacao + rollback
  - (b) preview = `EXPLAIN` + `COUNT(*)`, execute = `INSERT/UPDATE/DELETE` real
- **Escolha:** (b) — preview e read-only por construcao
- **Justificativa:** mais rapido (preview nao executa a mutacao); mais seguro (impossivel "vazar" pelo rollback se ocorrer falha); preview retorna metadata estruturado (plan + count) que e mais util para a IA decidir
- **Trade-off:** preview pode ser "imperfeito" — `count(*)` de WHERE conta linhas mas nao verifica constraints (FK/CHECK podem falhar no execute). Aceitavel: warnings sao um best-effort.
- **Reversivel:** sim, mas mudaria API

## D41 — `withDryRun` NAO abre transacao implicita
- **Opcoes:**
  - (a) `withDryRun` faz BEGIN ... COMMIT em torno do execute
  - (b) Sem transacao implicita; statements sao atomicos individualmente
- **Escolha:** (b)
- **Justificativa:** Postgres garante atomicidade por statement (`INSERT`/`UPDATE`/`DELETE` solo sao all-or-nothing). Adicionar BEGIN/COMMIT adiciona overhead e complexidade. Se F03 precisar de multi-statement DDL (raro), adicionar abstracao separada
- **Trade-off:** se aparecer caso de uso de "executar 2 INSERTs como unidade", precisara de novo helper. Improvavel em DML tools que sao single-statement
- **Reversivel:** sim

## D42 — `estimateAffected` com escape via `escapeIdent`
- **Escolha:** helper `escapeIdent(s)` em `src/db/identifier.ts` que retorna `"<s>"` com escape `""`; rejeita NUL bytes e strings vazias
- **Justificativa:** `pg` driver nao expoe `escapeIdentifier` como utility standalone; implementar localmente e mais simples que importar `pg-format`. `assertTableExists` (D23) ja validou que schema/table existem antes de chegar aqui, mas defense-in-depth: escape mesmo assim
- **Trade-off:** mais codigo proprio (vs depender de lib); manutencao pequena (regra de escape e simples e estavel)
- **Reversivel:** sim

## D43 — `listAffectedDependencies` via `pg_constraint` (nao `information_schema`)
- **Escolha:** consultar `pg_catalog.pg_constraint` com filtros `con.contype = 'f' AND con.confrelid = (schema.table)::regclass`
- **Justificativa:** consistente com D17 da F01-E02 (`pg_catalog` primario); mais rapido em DBs grandes; resolve `confrelid` para nome legivel via `pg_class` + `pg_namespace`
- **Trade-off:** nenhum significativo
- **Reversivel:** sim

## D44 — Output `DryRunResult` discriminated union
- **Escolha:** `{ mode: 'preview', ... }` ou `{ mode: 'executed', ... }` — TS discriminated union via campo `mode`
- **Justificativa:** caller usa `if (result.mode === 'preview') ...` com narrow correto; IDE e o cliente MCP (via JSON) tem mensagens claras
- **Reversivel:** sim

## D45 — `escapeIdent` regra: double-quote + escape de `"` interno; rejeita NUL byte
- **Implementacao:**
  ```ts
  if (typeof s !== 'string' || s === '' || s.includes('\0')) {
    throw new Error('Invalid identifier');
  }
  return '"' + s.replace(/"/g, '""') + '"';
  ```
- **Justificativa:** segue Postgres regras de quoted identifier; NUL byte e proibido pelo protocolo
- **Trade-off:** nao restringe caracteres "ruins" alem de NUL (deixa unicode passar); aceitavel — Postgres aceita
- **Reversivel:** sim

## D46 — Teste real `dry-run-e2e.test.ts` — **requisito explicito do usuario**
- **Cenario:** com Postgres em Testcontainer, criar tabela vazia; chamar `withDryRun` simulando uma tool de INSERT; verificar via `SELECT count(*)` que dry-run **NAO** inseriu e execute **inseriu**. Mesmo para DELETE.
- **Por que e importante:** F02-E04 entrega so o framework — sem ele provado E2E contra DB real, o contrato fica em fe. Testes unit com mocks nao garantem isso.
- **Acceptance:** count antes = count depois em preview; count depois - count antes = 1 em execute
- **Reversivel:** N/A (test e prova de propriedade)

## D47 — `previewPlan` rejeita SQL ja comecando com `EXPLAIN`
- **Escolha:** se input SQL ja for `EXPLAIN ...`, lanca erro claro `'Pass raw SQL — previewPlan adds EXPLAIN automatically'`
- **Justificativa:** evita `EXPLAIN (FORMAT JSON) EXPLAIN ...` que Postgres rejeita com syntax error
- **Trade-off:** caller precisa lembrar; documentado
- **Reversivel:** sim — detectar e pular wrap

## D48 — Cobertura alta para framework (>=90% em dry-run.ts)
- **Justificativa:** modulo critico de seguranca; baixa tolerancia a bugs
- **Trade-off:** mais tempo em test writing
- **Reversivel:** sim

---

## Alternativas descartadas
| Alternativa | Por que descartada |
|---|---|
| Preview = execute + ROLLBACK | Mais lento; risco de corrupcao se rollback falha; preview metadata fica menos rico |
| Transacao implicita em execute | Statements unitarios sao atomicos; complexidade desnecessaria |
| `pg-format`/`pg-escape` lib | Implementacao trivial em-house |
| Allow `EXPLAIN ANALYZE` no preview | ANALYZE executa a query — quebra invariante |
| Class-based withDryRun | Function + closures e mais idiomatico em TS moderno |

## Decisoes deferidas (para F02-E05 ou alem)
- Where-clause builder (`{ col: val }` -> `WHERE "col" = $N AND ...`) — F02-E05 (DML tools)
- Validacao de `confirm` strings invalidas — Zod no caller faz isso
- Multi-statement transacional — F03 se aparecer demanda em `alter_table` complexo

## Riscos abertos
- `count(*)` em tabela grande pode ser lento (~segundos) — usuario deve usar WHERE seletivo; documentar em tool description em F02-E05
- `pg_constraint.confrelid::regclass` falha se search_path nao ve o schema — sempre qualificar via JOIN explicito com `pg_namespace`
