# postgres-mcp

Servidor MCP (Model Context Protocol) para Postgres. Expoe 14 tools que permitem a um cliente MCP
(Claude Desktop, Claude Code) consultar e operar bases Postgres com seguranca — dry-run obrigatorio
em mutacoes DML/DDL.

**Status:** v1.0.0 — dev/local apenas. Publicado no npm como
[`@soarescbm/postgres-mcp`](https://www.npmjs.com/package/@soarescbm/postgres-mcp).

## Instalacao

```bash
npx -y @soarescbm/postgres-mcp
```

Requer Node 20+ e a variavel de ambiente `DATABASE_URL` (ver [Configuracao](#configuracao)).

---

## Quickstart

Pre-requisitos: Docker (para Postgres local) + Node 20+.

```bash
# 1. Subir Postgres local
docker compose up -d

# 2. (Opcional) Popular com dados de exemplo
docker compose exec -T postgres psql -U postgres_mcp -d postgres_mcp_dev < scripts/seed.sql

# 3. Instalar dependencias + build
npm install && npm run build

# 4. Rodar o servidor MCP
DATABASE_URL=postgresql://postgres_mcp:postgres_mcp@localhost:5433/postgres_mcp_dev node dist/index.js
```

O servidor **nao** le arquivos `.env` — as variaveis vem do ambiente do processo (export no shell,
`--env-file` do Node, ou o bloco `env` da config do cliente MCP). O `.env.example` documenta as
variaveis esperadas.

---

## Configuracao

Variaveis lidas do ambiente do processo (`.env.example` documenta todas):

| Variavel | Default | Descricao |
|---|---|---|
| `DATABASE_URL` | (obrigatoria) | Connection string Postgres. Ex.: `postgresql://user:pass@localhost:5433/db` |
| `POOL_MAX` | `5` | Tamanho maximo do connection pool |
| `STATEMENT_TIMEOUT_MS` | `10000` | Timeout por statement (ms) |
| `LOG_LEVEL` | `info` | Nivel de log: `info`, `warn` ou `error` |

> Logs vao para stderr; stdout e reservado para o protocolo MCP (stdio transport).

---

## Tools (14)

Todas as tools estao disponiveis via `tools/list`. A tabela abaixo esta em ordem alfabetica,
igual ao output real do servidor.

| Categoria | Tool | Exemplo de `arguments` |
|---|---|---|
| DDL | `alter_table` | `{"table":"users","action":{"type":"add_column","column":"bio","data_type":"text"},"confirm":false}` |
| DDL | `create_index` | `{"table":"users","columns":["email"],"confirm":false}` |
| DDL | `create_table` | `{"name":"posts","columns":[{"name":"id","type":"serial","primary_key":true},{"name":"title","type":"text"}],"confirm":false}` |
| DML | `delete_rows` | `{"table":"users","where":{"id":42},"confirm":false}` |
| Schema | `describe_table` | `{"table":"users"}` |
| DDL | `drop_index` | `{"name":"idx_users_email","confirm":false}` |
| DDL | `drop_table` | `{"table":"posts","confirm":false}` |
| DML | `insert_row` | `{"table":"users","values":{"email":"novo@example.com","role":"viewer"},"confirm":false}` |
| Schema | `list_constraints` | `{"table":"users"}` |
| Schema | `list_indexes` | `{"table":"users"}` |
| Schema | `list_schemas` | `{}` |
| Schema | `list_tables` | `{"schema":"public"}` |
| Query | `run_select` | `{"sql":"SELECT * FROM users WHERE id = $1","params":[1]}` |
| DML | `update_rows` | `{"table":"users","set":{"role":"admin"},"where":{"id":1},"confirm":false}` |

### Dry-run obrigatorio

Tools DML (`insert_row`, `update_rows`, `delete_rows`) e DDL (`create_table`, `alter_table`,
`drop_table`, `create_index`, `drop_index`) exigem `confirm: true` para executar de fato.
Com `confirm: false` (padrao), retornam um **preview** com SQL gerado, plan (`EXPLAIN`), e
warnings (colunas NOT NULL, foreign keys apontando para a tabela, etc.).

`run_select` aceita apenas instrucoes `SELECT` ou `EXPLAIN` — mutacoes sao rejeitadas.

---

## Cliente MCP

### Claude Desktop

Arquivo de configuracao (macOS): `~/Library/Application Support/Claude/claude_desktop_config.json`

```json
{
  "mcpServers": {
    "postgres-mcp": {
      "command": "npx",
      "args": ["-y", "@soarescbm/postgres-mcp"],
      "env": {
        "DATABASE_URL": "postgresql://postgres_mcp:postgres_mcp@localhost:5433/postgres_mcp_dev"
      }
    }
  }
}
```

### Claude Code

```bash
claude mcp add postgres-mcp --env DATABASE_URL=postgresql://user:pass@localhost:5433/db -- npx -y @soarescbm/postgres-mcp
```

Para rodar a partir do repositorio clonado, troque `npx -y @soarescbm/postgres-mcp` por
`node /path/to/postgres-mcp/dist/index.js` (apos `npm run build`).

---

## Compatibilidade Postgres

Testado em CI contra Postgres 13, 14, 15 e 16 (matrix automatica via GitHub Actions).
Versoes anteriores nao sao garantidas.

---

## Tipos suportados (round-trip)

Status verificado via testes de round-trip (`insert_row` + `run_select`):

| Tipo | Status | Notas |
|---|---|---|
| `uuid`, `text`, `varchar`, `integer`, `bigint` | OK | Round-trip nativo |
| `numeric(p,s)` | OK | Retornado como string (preserva precisao) |
| `boolean` | OK | `true`/`false` |
| `date`, `timestamp`, `timestamptz` | OK | Serializado em ISO 8601 |
| `json`, `jsonb` | OK | Deep equal preservado |
| `text[]`, `integer[]` | OK | Arrays 1-D |
| `bytea` | Best-effort | Retornado como `Buffer` Node |
| `interval` | Best-effort | Retornado como objeto `PostgresInterval` |
| Enum custom | OK | Round-trip pelo nome do valor |
| Tipos geometricos, `tsvector`, `pg_lsn` | Nao testado | Planejado para v1.x |

---

## Limitacoes conhecidas

- **Dev/local apenas.** Sem suporte a producao, multi-tenant ou autenticacao MCP avancada.
- **1 banco por instancia** — `DATABASE_URL` unica; sem connection pooling federado.
- **Sem migrations** — DDL deve ser gerenciado externamente (ex.: Flyway, Liquibase, psql).
- **DML/DDL exige `confirm: true`** — dry-run e padrao por seguranca; nao ha como desativar.
- **DDL com restricoes em v1:**
  - `create_table` nao suporta `CHECK` constraints nas colunas.
  - `create_index` suporta apenas `btree` (tipo padrao).
  - `alter_table` aceita 1 acao por chamada (`add_column`, `drop_column`, `rename_column`, `set_not_null`, `drop_not_null`, `set_default`, `drop_default`).
- **Particionamento, materialized views, triggers e functions:** fora do escopo de v1.

---

## Desenvolvimento

```bash
npm run typecheck        # zero erros TS strict
npm run lint             # zero warnings ESLint
npm test                 # unit + integration (Testcontainers)
npm run test:unit        # apenas testes unitarios
npm run test:integration # apenas testes de integracao
npm run test:coverage    # relatorio de cobertura
npm run dev              # watch mode com tsx
npm run build            # compila para dist/
```

Os testes de integracao sobem um container Postgres descartavel via Testcontainers — Docker
precisa estar rodando.

---

## Licenca

MIT
