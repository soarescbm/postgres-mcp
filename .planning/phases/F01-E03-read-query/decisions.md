# decisions.md — F01-E03 Read Query

> Decisoes herdam de F01-E01 (D01-D16) e F01-E02 (D17-D28). Aqui registram-se apenas as novas para F01-E03.

## D29 — Validador SQL: AST via `libpg-query` (primario) + fallback regex
- **Reafirma decisao do discovery 2026-05-17** com refinamento: o codigo do validator **carrega libpg-query lazy** (top-level `try { await import('libpg-query') } catch { ... ativa fallback }`); se falhar, registra warning em stderr no boot e usa regex defensivo.
- **Justificativa:** AST cobre adversarios (CTE com DELETE, comentarios, multi-statement) que regex nao pega; mas binding nativo pode falhar em algumas arquiteturas. Lazy load + fallback mantem o produto utilizavel mesmo nesse caso degradado.
- **Trade-off do fallback regex:** nao detecta CTE com mutacao embutida (case #25 do spec). Documentado no warning.
- **Reversivel:** facil (remover fallback ou trocar parser).

## D30 — Pacote: `libpg-query@^17` (versao alinhada com Postgres 17)
- **Versao:** `^17` (libpg-query segue major do Postgres; verificado em 2026-05-17 latest = `17.7.3`)
- **Binding nativo:** pre-built binaries para `darwin-arm64`, `darwin-x64`, `linux-x64`, `linux-arm64` (verificavel via `npm view libpg-query files`); se nao houver pre-built, compila on-install (gypfile)
- **Risco aberto:** se a versao 17 do parser tiver edge cases incompativeis com Postgres 13/14/15 (testados via Testcontainers em F04), revisitar
- **Reversivel:** trocar version range ou pacote (`pgsql-parser`, `pg-query-emscripten` como WASM alternativa)

## D31 — AST walker: blacklist por sufixo `Stmt`, allowlist `SelectStmt`+`ExplainStmt`
- **Algoritmo:** walk recursivo do parse_tree JSON; para cada objeto, se ele tem uma chave que termina em `Stmt` E nao e `SelectStmt`/`ExplainStmt`, rejeita
- **Justificativa:** robusto a qualquer Stmt node novo (futura compatibilidade com Postgres novos); falha-seguro (default reject)
- **Trade-off:** pode rejeitar nodes legitimos se Postgres introduzir um `XYZStmt` que e read-only — improvavel, registrar como risco
- **Reversivel:** ajustar allowlist se necessario

## D32 — Multi-statement detection
- `parse_tree` (do libpg-query) e um array; se `length > 1`, rejeita
- Para fallback regex: contar `;` significativos (depois de strip de comments e string literals)
- **Justificativa:** semantica clara — uma chamada = um statement
- **Reversivel:** sim (allow multiple em v1.x se aparecer demanda)

## D33 — SET/RESET sao **rejeitados** (apesar de nao mutar dados)
- **Opcoes:** allow (SHOW e benign); reject SET, allow SHOW; reject ambos
- **Escolha:** reject AMBOS na v1 (`VariableSetStmt`, `VariableShowStmt` nao estao na allowlist)
- **Justificativa:** SET muda estado de sessao (search_path, etc.) — fora do contrato "read-only". SHOW e read-only mas raramente util via IA. Manter superficie minima na v1.
- **Reversivel:** allow SHOW em v1.x se aparecer caso de uso

## D34 — `run_select` output: `columns` com `name + type` (resolvido via OID -> nome)
- **Opcoes:** retornar so `name`; retornar `name + dataTypeID`; retornar `name + type` (resolvido)
- **Escolha:** `{ name, type }` onde `type` e nome humano (`uuid`, `integer`, `jsonb`, etc.) resolvido por static map
- **Justificativa:** AI consumer prefere `integer` a `oid:23`; map estatico evita query extra por chamada
- **Trade-off:** map precisa ser mantido; tipos custom (extensions) viram `oid:N`
- **Reversivel:** sim — expandir map ou trocar para query dinamica

## D35 — `types-map.ts`: OIDs comuns mapeados estaticamente
- **Tipos cobertos (MUST):** 16 (bool), 17 (bytea), 20 (int8/bigint), 21 (int2/smallint), 23 (int4/integer), 25 (text), 700 (real/float4), 701 (double/float8), 1043 (varchar), 1082 (date), 1083 (time), 1114 (timestamp), 1184 (timestamptz), 1186 (interval), 1700 (numeric), 2950 (uuid), 114 (json), 3802 (jsonb), 142 (xml)
- **Arrays:** 1000-1099 OIDs sao common arrays; map para `<type>[]` (ex.: 1009 -> `text[]`)
- **Unknown:** fallback `oid:<N>`
- **Local:** `src/db/types-map.ts`
- **Reversivel:** facil expandir

## D36 — EXPLAIN integration: handler wrappa internamente
- Quando input tem `explain: true`, handler envolve SQL em `EXPLAIN (FORMAT JSON) ${userSql}` antes de chamar `query()`
- Validator e chamado no `userSql` original (ja garantido como SELECT/EXPLAIN)
- O wrapper `EXPLAIN (FORMAT JSON)` por si so passa pelo validador porque resulta em `ExplainStmt` — mas como ja validamos o conteudo do user antes, isso e duplicado; pode ser otimizado para apenas validar o userSql
- **Trade-off:** se user ja passou `EXPLAIN ANALYZE SELECT ...` com `explain: true`, gera `EXPLAIN (FORMAT JSON) EXPLAIN ANALYZE ...` que e SQL invalido. Solucao: se SQL ja comeca com EXPLAIN, nao envelopar (ou: documentar e deixar Postgres lancar erro)
- **Escolha:** documentar — usuario nao deve passar EXPLAIN no SQL E `explain: true` simultaneamente. Se ocorrer, Postgres rejeita com syntax error -> `wrapDbError` -> `INVALID_QUERY`
- **Reversivel:** sim (detectar prefixo EXPLAIN e pular wrap)

## D37 — Sem limite de tamanho de resposta em v1
- Documentado no description do tool: usuario deve usar `LIMIT`
- **Risco:** AI pode emitir queries massivas e estourar context. Aceitavel para uso pessoal/dev (target v1)
- **Reversivel:** adicionar `max_rows` opcional em v1.x

## D38 — Cobertura: 30+ unit tests para validator + 6+ integration para run_select
- Reflete a importancia do validator (gate de seguranca critico)
- Adversarios (string literals, comentarios, CTEs) sao essenciais

---

## Alternativas descartadas
| Alternativa | Por que descartada |
|---|---|
| Regex como primario | Falha em CTEs com mutacao e em strings com palavras-chave; AST cobre |
| `pg-query-emscripten` (WASM) em vez de native binding | WASM mais lento (~10x) e maior; native preferido se disponivel |
| `pgsql-parser` (TS pure) | Menos mantido; libpg-query e o oficial |
| Allow `SHOW` em v1 | Superficie minima; pode adicionar em v1.x |
| Caching de AST entre chamadas | libpg-query e <1ms; cache adiciona complexidade |
| `dataTypeID` cru em output | UX ruim para AI; type name e expressivo |
| Query dinamica de `pg_type` para resolver OIDs | +1 query por SELECT do user; latencia desnecessaria |

## Decisoes deferidas
- Limite de rows / tamanho de resposta — v1.x
- Allow `SHOW` para introspection — v1.x
- Suporte a tipos custom (citext, hstore, PostGIS) — v1.x; types-map.ts expande
- AST walking detalhado para SECURITY DEFINER functions — v1.x (functions called in SELECT podem ter side effects)

## Riscos abertos
- **libpg-query binding nao instala em algum dev machine** — coberto pelo fallback regex
- **Postgres 18 (futuro) introduz Stmt node novo nao-read-only** — risco real mas baixo na janela v1; D31 e default-reject entao node novo seria rejeitado por seguranca
- **AST walker tem bug em CTE recursiva** — mitigado com test case explicito (#25 do spec)
- **Pre-built binary de libpg-query nao existe para darwin-arm64** em pratica — descobrir durante `npm install`; se acontecer, fallback regex ativa automaticamente
