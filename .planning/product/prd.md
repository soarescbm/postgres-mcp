# PRD — postgres-mcp

## 1. Overview
**Produto:** `postgres-mcp` — servidor MCP (Model Context Protocol) sobre stdio que expoe um banco Postgres ao Claude Code (ou outros clientes MCP) atraves de tools dedicadas por operacao, com dry-run obrigatorio em operacoes destrutivas.

**Por que existe:** eliminar o ciclo manual de "colar schema no chat -> IA gera SQL -> eu colo e executo no psql" em sessoes de desenvolvimento local. A IA passa a navegar e operar o banco diretamente, com preview obrigatorio antes de qualquer mutacao.

## 2. Goals and Metrics
| Goal | Metrica de sucesso v1 |
|---|---|
| Eliminar colagem manual de schema | A IA consegue responder "quais tabelas existem?" sem ajuda — 100% das vezes |
| Permitir mutacoes seguras assistidas | Dry-run impede 100% das execucoes destrutivas nao confirmadas |
| Uso diario imediato | O smoke test (secao 6) passa de ponta a ponta em <5 min de setup |
| Estabilidade | Zero crashes em uma semana de uso diario contra DB de dev |
| Manutenibilidade | Cobertura >=70% em `src/db/` e `src/tools/` |

## 3. Requisitos Funcionais (MoSCoW)

### MUST (v1)
- Conexao via `DATABASE_URL` (env), pool unico (`pg.Pool`), encerramento gracioso em SIGINT/SIGTERM
- Transporte **stdio** apenas
- **Tools de schema/leitura** (sem dry-run):
  - `list_schemas`
  - `list_tables` (filtro por schema)
  - `describe_table` (colunas, tipos, nullable, defaults, constraints, PK/FK)
  - `list_indexes` (por tabela)
  - `list_constraints` (por tabela)
  - `run_select` (executa apenas SELECT/EXPLAIN — validacao por AST simples ou regex defensivo)
- **Tools de DML** (dry-run obrigatorio):
  - `insert_row` (table, values) — preview mostra a row a inserir + checagem de constraints
  - `update_rows` (table, set, where) — preview mostra `count` afetado e plano `EXPLAIN`
  - `delete_rows` (table, where) — preview mostra `count` afetado e plano `EXPLAIN`
- **Tools de DDL** (dry-run obrigatorio):
  - `create_table` (name, columns, schema)
  - `alter_table` (acoes: add_column, drop_column, rename_column, set_default, set_nullable)
  - `drop_table` (name, cascade?)
  - `create_index` (table, columns, unique?, name?)
  - `drop_index` (name)
- **Contrato de dry-run:** toda tool destrutiva aceita `confirm: boolean`. Default `false` -> retorna apenas o preview. Para executar de fato, segunda chamada com `confirm: true`.
- Erros `pg` convertidos para `McpError` com `code` + `message` curtos, sem stack interno
- Logs em **stderr** (stdout reservado ao protocolo MCP)

### SHOULD (v1.x)
- Resources MCP expondo schema do banco como contexto (URI: `postgres://schema/<schema>/<table>`)
- `EXPLAIN ANALYZE` opcional em `run_select`
- Cobertura para tipos comuns: `uuid`, `json`/`jsonb`, arrays, `timestamptz`, `numeric`

### COULD
- Tipos exoticos (`enum`, `range`, `geometry` via PostGIS)
- Tool `list_locks` (inspecionar locks ativos no DB)
- Configuracao de pool via env (`POOL_MAX`, `STATEMENT_TIMEOUT_MS`)

### WON'T (v1)
- Transporte HTTP/SSE
- Multi-database (multiplas conexoes)
- Migrations / versionamento de schema
- Producao ou staging (apenas dev/local)
- Publicacao no npm registry com README rico
- Confirmacao via transacao explicita (`begin`/`commit` separados) — apenas dry-run

## 4. Requisitos Nao-Funcionais
| Categoria | Requisito |
|---|---|
| Performance | Tools de schema respondem em <500ms para bancos com ate 200 tabelas |
| Seguranca | Queries parametrizadas (`$1`); `DATABASE_URL` nunca logada; sem SQL concat |
| Confiabilidade | `statement_timeout` default 10s; pool max 5 conexoes; pool encerra em SIGINT/SIGTERM |
| Manutenibilidade | TS strict; eslint sem warnings; >=70% cobertura em `src/db/` e `src/tools/` |
| Observabilidade | Logs JSON em stderr com nivel (`info`, `warn`, `error`) e correlacao por request |
| Compatibilidade | Node 20+; Postgres 13/14/15/16 (matriz de testes) |

## 5. Escopo
**Dentro:** servidor MCP stdio, ferramentas dedicadas para CRUD + DDL basico, dry-run em mutacoes, dev/local.
**Fora:** HTTP/SSE, multi-DB, migrations, prod, distribuicao publica polida, confirmacao via transacao.

## 6. User Stories (com criterios de aceite)

### US-01 — Listar tabelas
**Como** dev usando Claude Code, **quero** pedir "lista as tabelas do schema public" e receber a lista, **para** navegar no banco sem psql.
**AC:** `list_tables(schema='public')` retorna `[{name, schema, type}]`; tempo <500ms para ate 200 tabelas.

### US-02 — Descrever tabela
**Como** dev, **quero** "descreve a tabela users" e receber colunas, tipos, constraints, indices.
**AC:** `describe_table` retorna `columns[]`, `constraints[]`, `indexes[]`, `primary_key`, `foreign_keys[]`.

### US-03 — Consultar dados
**Como** dev, **quero** rodar SELECT ad-hoc com a IA escrevendo SQL.
**AC:** `run_select(sql)` aceita apenas SELECT/EXPLAIN; rejeita qualquer outro statement com erro claro; retorna `{columns, rows, rowCount, durationMs}`.

### US-04 — Criar tabela com confirmacao
**Como** dev, **quero** "cria tabela todos com id, title, done" e ver o DDL antes.
**AC:** `create_table(...)` sem `confirm` -> retorna `{preview: "CREATE TABLE...", warnings: []}`; com `confirm: true` -> executa e retorna `{executed: true}`.

### US-05 — Inserir/Atualizar/Deletar com preview
**Como** dev, **quero** preview obrigatorio antes de mutacao.
**AC:** `insert_row`, `update_rows`, `delete_rows` sem `confirm` -> retornam `{preview, estimatedRows, plan}`; com `confirm: true` -> executam e retornam `{affectedRows}`.

### US-06 — Drop com confirmacao
**Como** dev, **quero** que `drop_table` mostre cascada/dependencias antes.
**AC:** preview lista FKs que serao afetadas; execucao real exige `confirm: true`.

### US-07 — Erros legiveis
**Como** dev, **quero** mensagens de erro Postgres claras (constraint violation, syntax error, type mismatch).
**AC:** erros `pg` mapeados para `McpError` com `code` (ex.: `INVALID_QUERY`, `CONSTRAINT_VIOLATION`) e `message` humano-legivel.

## 7. Restricoes Tecnicas
- TypeScript strict, Node 20+
- `@modelcontextprotocol/sdk` (stdio)
- `pg` (node-postgres)
- Postgres 13+
- `vitest` + Testcontainers (ou docker-compose) para integration
- `eslint` + `prettier`
- Sem dependencia em ORM (Prisma/Drizzle) — SQL puro via `pg`

## 8. Riscos
| # | Risco | Severidade | Mitigacao |
|---|---|---|---|
| R-01 | DROP/DELETE executado por engano | Alta | Dry-run obrigatorio + flag `confirm: true` + preview com count e plano |
| R-02 | Pool exaurido / query trancando | Media | `statement_timeout=10s`, pool max=5, tool `list_locks` em SHOULD |
| R-03 | Tipos Postgres exoticos quebram serializacao | Media | Matriz de tipos em integration tests (uuid, jsonb, arrays, timestamptz, numeric) |
| R-04 | SDK MCP / debug ruim | Media | Logs JSON em stderr, error wrapping com contexto, integration tests por tool |
| R-05 | Distribuir publico antes de estar pronto | Baixa | v1 nao publica em npm; usar via `node dist/index.js` local ate v2 |

## 9. Timeline (~4 semanas)
- **F01 — Scaffold + Schema/Read** (1 sem): bootstrap TS, pool, `list_schemas`, `list_tables`, `describe_table`, `list_indexes`, `list_constraints`, `run_select`
- **F02 — DML com dry-run** (1 sem): `insert_row`, `update_rows`, `delete_rows`, contrato `confirm` testado
- **F03 — DDL com dry-run** (1 sem): `create_table`, `alter_table`, `drop_table`, `create_index`, `drop_index`
- **F04 — Hardening** (1 sem): integration tests com matriz de tipos, logging estruturado, tratamento de timeout/lock, README de uso, smoke test ponta a ponta

## 10. Apendices
- **Smoke test v1 (definicao de pronto):** ver Secao 2; executar lista -> descricao -> SELECT -> CREATE -> INSERT -> DROP, todos com confirmacao quando aplicavel, sem erros.
- **Variaveis de ambiente esperadas:** `DATABASE_URL` (obrigatoria), `POOL_MAX` (opcional, default 5), `STATEMENT_TIMEOUT_MS` (opcional, default 10000).
- **Stack:** ver Secao 12 do `CLAUDE.md`.
