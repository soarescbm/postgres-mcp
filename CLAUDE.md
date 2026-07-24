# CLAUDE.md — postgres-mcp

> Memoria operacional do projeto. Contrato central que governa os agentes PWDEV-CODE.
> Mantenha este arquivo curto e factual — quando uma decisao mudar, atualize a secao correspondente.

---

## 1. Identidade do Projeto

- **Nome:** postgres-mcp — publicado no npm como [`@soarescbm/postgres-mcp`](https://www.npmjs.com/package/@soarescbm/postgres-mcp)
- **Tipo:** Biblioteca / servidor (CLI distribuivel via npx)
- **Status:** v1.0.0 publicada em 2026-07-24 (iniciado em 2026-05-16; escopo v1 do PRD 100% completo)
- **Repositorio:** https://github.com/soarescbm/postgres-mcp (publico, branch `main`, CI matrix PG 13-16)
- **Idioma de trabalho:** Portugues (PT-BR). Termos tecnicos (API, MCP, stdio, query) permanecem em ingles.

## 2. Missao

Servidor MCP (Model Context Protocol) para Postgres. Expoe ferramentas e recursos que permitem a um cliente MCP (Claude Code, Claude Desktop, etc.) consultar e operar bases Postgres com seguranca.

## 3. Escopo

> Fonte da verdade: `PRD.md` (ou `.planning/product/prd.md`).

**Dentro do escopo (v1):**
- Conexao a um banco Postgres via env `DATABASE_URL`, pool unico (`pg.Pool`), encerramento gracioso em SIGINT/SIGTERM
- Transporte stdio
- Tools dedicadas de schema/leitura (sem dry-run): `list_schemas`, `list_tables`, `describe_table`, `list_indexes`, `list_constraints`, `run_select` (apenas SELECT/EXPLAIN)
- Tools de DML com dry-run obrigatorio: `insert_row`, `update_rows`, `delete_rows`
- Tools de DDL com dry-run obrigatorio: `create_table`, `alter_table`, `drop_table`, `create_index`, `drop_index`
- Erros mapeados para `McpError`; logs em stderr
- Ambiente alvo: dev/local apenas

> Escopo v1 entregue e publicado (v1.0.0). Itens abaixo permanecem fora ate decisao em contrario (candidatos a v1.x/v2).

**Fora do escopo (v1):**
- Transporte HTTP/SSE
- Multi-database (multiplas conexoes)
- Migrations / versionamento de schema
- Producao ou staging
- Confirmacao via transacao explicita (`begin`/`commit` separados) — apenas dry-run

Deferidos para v1.x: 5 findings LOW registrados no verify de F03/F04 (ver `.planning/state.md`); tipos geometricos/`tsvector`/`pg_lsn` sem teste de round-trip.

## 4. Stack Tecnico

| Camada | Escolha | Observacoes |
|---|---|---|
| Linguagem | TypeScript (strict) | Node 20+ LTS |
| SDK MCP | `@modelcontextprotocol/sdk` | Implementacao TS oficial |
| Driver Postgres | `pg` (node-postgres) | Pool de conexoes com config padrao |
| Build | `tsc` | Saida `dist/`, bin `postgres-mcp` (shebang em `src/index.ts`) |
| Test runner | `vitest` | Unit + integration |
| Lint/format | `eslint` + `prettier` | Config padrao + `@typescript-eslint` |
| Tipagem | TS strict, `noImplicitAny`, `strictNullChecks` | |

## 5. Estrutura do Repositorio

```
postgres-mcp/
├── src/
│   ├── index.ts          # Entry point (shebang) - inicializa servidor MCP stdio
│   ├── server.ts         # Configuracao do Server MCP
│   ├── env.ts / log.ts   # Config via process.env (NAO le .env) / logger JSON stderr
│   ├── tools/            # Uma ferramenta MCP por arquivo (14 tools)
│   ├── db/               # Pool pg, queries, builders SQL, dry-run, validadores
│   └── types.ts          # Tipos compartilhados
├── tests/
│   ├── unit/
│   └── integration/      # Sobe Postgres em container (Testcontainers ou docker-compose)
├── .planning/            # Workspace PWDEV-CODE (versionado, exceto pwdev-audit.db)
├── .claude/              # Configs Claude Code
├── package.json
├── tsconfig.json
└── CLAUDE.md
```

## 6. Convencoes de Codigo

- **Nomes de arquivos:** kebab-case (`list-tables.ts`, `db-pool.ts`)
- **Nomes de simbolos:** camelCase para variaveis/funcoes, PascalCase para classes/tipos
- **Tools MCP:** nome em snake_case (convencao MCP), ex.: `list_tables`, `describe_table`, `run_query`
- **Imports:** absolutos via `tsconfig.paths` quando util; relativos para arquivos do mesmo diretorio
- **Estilo:** prettier padrao (2 espacos, single quotes, trailing comma)
- **Sem comentarios desnecessarios** — codigo deve ser auto-explicativo; comentarios apenas para WHY nao-obvio

## 7. Padroes Arquiteturais

- **Separacao tools/resources/db:** cada tool MCP delega para uma funcao em `db/` que retorna dados ja sanitizados
- **Tools dedicadas por operacao:** uma tool por operacao (`insert_row`, `update_rows`, `create_table`, etc.), em vez de tools genericas `run_query`/`run_mutation`. `run_select` e a unica excecao (espaco de SELECT infinito)
- **Dry-run obrigatorio em mutacoes:** toda tool de DML/DDL aceita `confirm: boolean`. Default `false` -> retorna preview (linhas afetadas + `EXPLAIN` quando aplicavel + warnings). `confirm: true` -> executa de fato. `run_select` aceita apenas `SELECT`/`EXPLAIN` (validado por AST/regex defensivo)
- **Pool unico:** uma instancia de `pg.Pool` no processo, criada em `server.ts`, encerrada em `SIGINT`/`SIGTERM`. `statement_timeout=10s`, `max=5`
- **Erros:** capturar `pg` errors, converter para `McpError` com `code` (`INVALID_QUERY`, `CONSTRAINT_VIOLATION`, etc.) e `message` claros; nunca vazar stack interno completo ao cliente
- **Logs:** stderr (stdout reservado para protocolo MCP); formato JSON com nivel e correlacao por request

## 8. Testes

- **Unit:** funcoes puras em `db/` e validadores de input das tools, sem Postgres real
- **Integration:** subir Postgres descartavel (preferencia: Testcontainers); rodar tools end-to-end
- **Cobertura alvo:** 70%+ em `src/db/` e `src/tools/`
- **CI:** rodar `vitest run --coverage` + `tsc --noEmit` + `eslint`

## 9. Seguranca

- **Connection string:** apenas via env var (`DATABASE_URL`); nunca hardcoded; nunca logada
- **Query execution:** `run_select` aceita apenas `SELECT`/`EXPLAIN` (validado por AST simples ou regex defensivo); mutacoes via tools dedicadas com dry-run obrigatorio
- **Sem SQL injection:** queries dinamicas via `$1` placeholders do `pg`, nunca concat de strings
- **`.env` NUNCA versionado** — `.env.example` documenta variaveis esperadas
- **Read-only role recomendada:** documentar no README que usuario Postgres deve ter privilegios minimos

## 10. Workflow de Desenvolvimento

1. `/pwdev-code:discover` ou `/pwdev-code:product prd` — definir feature
2. `/pwdev-code:design` — produzir spec.md
3. `/pwdev-code:plan` — quebrar em waves/tasks
4. `/pwdev-code:execute` — executor agent implementa
5. `/pwdev-code:review` — code-reviewer + qa em paralelo
6. `/pwdev-code:verify` — verdict final

Para tarefas pequenas (ate 5 arquivos): `/pwdev-code:quick`.

## 11. Branch Strategy & Commits

- **Branch:** `feature/<slug>` para features, `fix/<slug>` para bugs, `chore/<slug>` para manutencao
- **Commits:** Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `test:`, `refactor:`)
- **PR:** uma feature por PR; descricao referencia spec.md da fase
- **Merge:** squash quando feature completa; rebase para fixes

### Release / publicacao npm

- `prepublishOnly` roda typecheck + lint + unit + build automaticamente no `npm publish`
- Conta npm exige 2FA: publish e feito pelo usuario com granular access token de curta duracao (revogar apos)
- Fluxo: bump de versao -> commit -> `git tag vX.Y.Z` + push -> `npm publish` -> GitHub Release
- Push de `.github/workflows/` so via SSH (token do `gh` sem escopo `workflow`)
- Gotcha: `npx -y @soarescbm/postgres-mcp` falha DENTRO deste repositorio (npx resolve o proprio pacote); para MCP local deste projeto usar o bin global (`npm i -g`)

## 12. Repository Conventions

| Item | Valor |
|---|---|
| **Stack principal** | TypeScript (Node 20+) |
| **Framework** | `@modelcontextprotocol/sdk` |
| **Database** | Postgres (cliente: `pg`) |
| **Test runner** | `vitest` |
| **Linter** | `eslint` + `@typescript-eslint` |
| **Formatter** | `prettier` |
| **Transport MCP** | stdio |
| **Build** | `tsc` (saida em `dist/`) |
| **Package manager** | npm (padrao) — pode migrar para pnpm |
| **Pacote npm** | `@soarescbm/postgres-mcp` (public, `latest` = 1.0.0) |
| **Repositorio** | `github.com/soarescbm/postgres-mcp` |
| **Idioma codigo/identificadores** | Ingles |
| **Idioma docs e comentarios** | Portugues (PT-BR) |

## 13. Governanca PWDEV-CODE

- **Framework:** PWDEV-CODE v1.2.0
- **Perfil de modelo:** Performance (Opus para maioria dos agentes)
- **Auditoria:** desativada (`.planning/pwdev-audit.db` nao versionado se ativada)
- **Intensidade padrao:** standard
- **Workspace:** `.planning/` versionado (exceto `pwdev-audit.db*`)
- **Decisoes arquiteturais:** registradas em `.planning/phases/<F##-slug>/decisions.md`

## 14. Quick Commands

| Acao | Comando |
|---|---|
| Status do projeto | `/pwdev-code:session` |
| Criar PRD | `/pwdev-code:product prd` |
| Gerar roadmap | `/pwdev-code:product roadmap` |
| Iniciar feature | `/pwdev-code:discover` |
| Tarefa rapida | `/pwdev-code:quick` |
| Design da fase | `/pwdev-code:design` |
| Planejamento | `/pwdev-code:plan` |
| Execucao | `/pwdev-code:execute` |
| Review (code + qa) | `/pwdev-code:review` |
| Verificacao final | `/pwdev-code:verify` |
| Saude do projeto | `/pwdev-code:health` |
| Auditoria de deps | `/pwdev-code:health --deps` |
| Configurar MCP servers | `/pwdev-code:init mcp` |

### Comandos de projeto (npm — apos `npm init`)

| Acao | Comando |
|---|---|
| Build | `npm run build` |
| Dev (watch) | `npm run dev` |
| Test | `npm test` |
| Test (watch) | `npm run test:watch` |
| Cobertura | `npm run test:coverage` |
| Lint | `npm run lint` |
| Type-check | `npm run typecheck` |
| Executar servidor (local) | `node dist/index.js` |
