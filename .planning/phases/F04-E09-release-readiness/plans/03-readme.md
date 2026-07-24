# Plan 03 — README.md (release readiness documentation)

**Wave:** W1 (paralelo com P01/P02)
**Feature(s) cobertas:** Exit criteria do PHASE.md F04 ("README presente com setup + smoke test scripted")
**Spec sections:** §2 entregavel 1; §3 conteudo de cada secao; §5 README acceptance; §7 prohibitions
**Decisoes aplicadas:** D82 (PT-BR + termos tecnicos em ingles), D86 (so documenta o que existe)
**Dependencias:** estado atual F04-E08 (14 tools registradas + observability ampliada + matriz PG do E07 + tipos round-trip do E07)

## Required Context
- `.planning/phases/F04-E09-release-readiness/spec.md` — §3 secoes obrigatorias do README
- `.planning/phases/F04-E09-release-readiness/decisions.md` — D82, D86
- `package.json` (scripts e dependencies para documentar)
- `docker-compose.yml` (porta 5433 — quickstart)
- `.env.example` (variaveis suportadas)
- `scripts/seed.sql` (referenciado no quickstart)
- 14 tools registradas em `src/tools/index.ts` (lista alfabetica para README)

---

## T03-1 — `README.md` completo

**Files (1):** `README.md` (new)

**Actions (7):**

1. **Header + descricao curta:**
   ```markdown
   # postgres-mcp

   Servidor MCP (Model Context Protocol) para Postgres. Expoe 14 tools que permitem a um cliente MCP (Claude Desktop, Claude Code) consultar e operar bases Postgres com seguranca — dry-run obrigatorio em mutacoes DML/DDL.

   **Status:** v0.1.0 — release interno, dev/local apenas.
   ```

2. **Quickstart (4 comandos):**
   ```markdown
   ## Quickstart

   Pre-requisitos: Docker (para Postgres local) + Node 22+.

   \`\`\`bash
   # 1. Subir Postgres local
   docker compose up -d

   # 2. (Opcional) Popular com dados de exemplo
   docker compose exec -T postgres psql -U postgres_mcp -d postgres_mcp_dev < scripts/seed.sql

   # 3. Instalar dependencias + build
   npm install && npm run build

   # 4. Rodar o servidor MCP
   node dist/index.js
   \`\`\`

   O servidor le `.env` (copie de `.env.example`); variavel obrigatoria: `DATABASE_URL`.
   ```

3. **Tools (14) em tabela:**
   ```markdown
   ## Tools (14)

   | Categoria | Tool | Exemplo (input JSON-RPC arguments) |
   |---|---|---|
   | Schema | `list_schemas` | `{}` |
   | Schema | `list_tables` | `{ "schema": "public" }` |
   | Schema | `describe_table` | `{ "table": "users" }` |
   | Schema | `list_indexes` | `{ "table": "users" }` |
   | Schema | `list_constraints` | `{ "table": "users" }` |
   | Query | `run_select` | `{ "sql": "SELECT * FROM users WHERE id = $1", "params": [1] }` |
   | DML | `insert_row` | `{ "table": "users", "values": {"email":"x@y.com"}, "confirm": false }` |
   | DML | `update_rows` | `{ "table": "users", "set":{"role":"admin"}, "where":{"id":1}, "confirm": false }` |
   | DML | `delete_rows` | `{ "table": "users", "where":{"id":1}, "confirm": false }` |
   | DDL | `create_table` | `{ "name":"t", "columns":[{"name":"id","type":"serial","primary_key":true}], "confirm": false }` |
   | DDL | `alter_table` | `{ "table":"t", "action":{"type":"add_column","column":"x","data_type":"text"}, "confirm": false }` |
   | DDL | `drop_table` | `{ "table":"t", "confirm": false }` |
   | DDL | `create_index` | `{ "table":"users", "columns":["email"], "confirm": false }` |
   | DDL | `drop_index` | `{ "name":"idx_users_email", "confirm": false }` |

   **Dry-run obrigatorio:** tools DML/DDL exigem `confirm: true` para executar. Sem `confirm` (ou `confirm: false`), retornam preview com SQL gerado, plan (EXPLAIN), e warnings (NOT NULL, FKs apontando, etc.).
   ```

4. **Configuracao + Cliente MCP:**
   ```markdown
   ## Configuracao

   Copie `.env.example` para `.env` e ajuste:

   | Variavel | Default | Descricao |
   |---|---|---|
   | `DATABASE_URL` | (obrigatoria) | Connection string Postgres |
   | `POOL_MAX` | `5` | Tamanho maximo do pool |
   | `STATEMENT_TIMEOUT_MS` | `10000` | Timeout por query (ms) |
   | `LOG_LEVEL` | `info` | `info`/`warn`/`error` |

   ## Cliente MCP

   ### Claude Desktop
   Arquivo: `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS)

   \`\`\`json
   {
     "mcpServers": {
       "postgres-mcp": {
         "command": "node",
         "args": ["/path/to/postgres-mcp/dist/index.js"],
         "env": {
           "DATABASE_URL": "postgresql://user:pass@localhost:5433/db"
         }
       }
     }
   }
   \`\`\`

   ### Claude Code
   \`\`\`bash
   claude mcp add postgres-mcp -- node /path/to/postgres-mcp/dist/index.js
   \`\`\`
   ```

5. **Compatibilidade + Tipos:**
   ```markdown
   ## Compatibilidade Postgres

   Testado em CI contra Postgres 13, 14, 15, 16 (matrix automatica).

   ## Tipos suportados (round-trip via insert_row/run_select)

   | Tipo | Status | Notas |
   |---|---|---|
   | uuid, text, varchar, integer, bigint | OK | Round-trip nativo |
   | numeric(p,s) | OK | Retornado como string (preserva precisao) |
   | boolean, date, timestamp, timestamptz | OK | timestamps em ISO 8601 |
   | json, jsonb | OK | Deep equal |
   | text[], integer[] | OK | Arrays 1-D |
   | bytea, interval | Best-effort | Buffer / objeto PostgresInterval |
   | Enum (custom) | OK | Round-trip pelo nome do valor |
   | Tipos geometricos, tsvector, pg_lsn | Nao testado | v1.x |
   ```

6. **Limitacoes + Desenvolvimento + Licenca:**
   ```markdown
   ## Limitacoes conhecidas

   - **Dev/local apenas.** Sem suporte a producao, multi-tenant, ou autenticacao MCP avancada.
   - **1 banco por instancia** — `DATABASE_URL` unica; sem connection pooling federado.
   - **Sem migrations** — DDL deve ser gerenciado externamente.
   - **DML/DDL exige `confirm: true`** — dry-run e padrao por seguranca.
   - **DDL com restricoes em v1:** sem CHECK em `create_table` columns; `create_index` so `btree`; `alter_table` 1 acao por chamada.
   - **Particionamento, materialized views, triggers, functions:** out-of-scope v1.

   ## Desenvolvimento

   \`\`\`bash
   npm run typecheck   # zero erros TS strict
   npm run lint        # zero warnings
   npm test            # ~407 tests verde (unit + integration via Testcontainers)
   npm run dev         # watch mode com tsx
   \`\`\`

   ## Licenca

   [a definir]
   ```

7. **Validacoes finais antes de submeter:**
   ```bash
   # Verificar markdown valido (links internos, sintaxe basica)
   # Nao usar tool externa — visual review e wc -l
   wc -l README.md  # esperado: 150-250 linhas

   # Verificar que todas as 14 tools estao listadas
   grep -c "^| " README.md  # esperado: >= 14 rows na tabela de tools + outras

   # Verificar quickstart e reproducivel localmente (manual)
   ```

**Acceptance:**
- [ ] `README.md` criado em raiz do projeto
- [ ] Secoes presentes: Header, Quickstart, Tools (14), Configuracao, Cliente MCP, Compatibilidade, Tipos, Limitacoes, Desenvolvimento, Licenca
- [ ] PT-BR + termos tecnicos em ingles (D82)
- [ ] Nada documentado que nao existe no codigo (D86)
- [ ] Links internos validos
- [ ] Quickstart reproducivel em maquina nova (validavel manualmente apos P02 estar verde)

---

## Stop conditions herdadas (spec §6)
- **Stop #1** (quickstart falha em maquina nova): validavel apenas em smoke manual; documentar limitacoes conhecidas
- Demais stops aplicam a P01/P02

## Notas
- README e arquivo unico — nao quebrar em multiplos arquivos para v1
- Exemplos JSON-RPC sao **representativos** — usuario pode ver schemas completos via `tools/list` no proprio servidor
- Secao "Tipos suportados" reflete EXATAMENTE o que o round-trip test (E07) cobre — sincronia obrigatoria
- "Licenca: [a definir]" intencional — decisao de licenca e separada, fora de F04
- Sem screenshots ou videos — v1.x considerar
