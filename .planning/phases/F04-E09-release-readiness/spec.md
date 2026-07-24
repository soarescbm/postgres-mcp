# spec.md — F04-E09 Release Readiness

**Phase slug:** `F04-E09-release-readiness`
**Foco:** entregar `README.md` + scripted smoke ponta-a-ponta + cleanup selecionado de LOWs acumulados das fases anteriores
**Features cobertas:** (sem FT explicito no roadmap; cobre exit criteria de F04 PHASE.md + cleanup do acumulado)
**Entrada:** F04-E07 + F04-E08 concluidas (CI matrix + observability ampliada)
**Saida esperada:** README com quickstart + cliente MCP config + lista de 14 tools + tipos suportados; test `tests/integration/e2e-smoke.test.ts` exercitando 14 tools end-to-end via spawn JSON-RPC; selecao de 4-6 LOWs aplicados (regex `\s` da F03-E06 obrigatorio)

---

## 1. Persona

Tech writer + engenheiro de release com proficiencia em:
- Documentacao tecnica concisa e acionavel (quickstart em <5min de leitura)
- Integration testing end-to-end via spawn de subprocess + JSON-RPC stdin
- Triagem de tech debt (decidir o que aplicar vs deferir)
- Configuracao de clientes MCP (`claude_desktop_config.json`, Claude Code `settings.json`)

Skills ativas: nenhuma adicional alem do que ja esta em `.planning/context/` e CLAUDE.md.

---

## 2. Objective

Entregar **release readiness para uso interno (dev/local)** em 3 entregaveis verificaveis:

1. `README.md` com: quickstart (4 comandos), .env exemplo, secao MCP client config (Claude Desktop + Claude Code), lista das 14 tools com 1 exemplo JSON-RPC cada, compatibilidade PG 13-16, tipos suportados (cross-ref com FT22), limitacoes conhecidas (dev/local, sem multi-db, etc.).
2. `tests/integration/e2e-smoke.test.ts` que sobe Testcontainer + spawn `node dist/index.js` + envia 14 chamadas via stdin + valida cada resposta. Cobre tools/list + 1 representante de cada categoria (read, mutation preview, mutation execute, DDL preview, DDL execute). Total ~10 chamadas (alguns tools compartilham flow).
3. Cleanup selecionado: **MED do regex `\s` em F03-E06 (obrigatorio)** + 3-5 LOWs estruturais (imports duplicados, asserts fracos, branches faltantes) — explicitar quais sao aplicados e quais ficam deferidos para v1.x.

---

## 3. Inputs

### Entregavel 1 — README.md

**Secoes obrigatorias:**

```markdown
# postgres-mcp

Servidor MCP (Model Context Protocol) para Postgres. Expoe 14 tools que permitem a um cliente MCP (Claude Desktop, Claude Code) consultar e operar bases Postgres com seguranca (dry-run obrigatorio em mutacoes).

## Quickstart

\`\`\`bash
docker compose up -d
docker compose exec -T postgres psql -U postgres_mcp -d postgres_mcp_dev < scripts/seed.sql
npm install
npm run build && node dist/index.js
\`\`\`

## Configuracao

Copie `.env.example` para `.env` e ajuste `DATABASE_URL`. Variaveis suportadas: ...

## Tools (14)

| Categoria | Tool | Exemplo |
|---|---|---|
| Schema | list_schemas | `{"name":"list_schemas","arguments":{}}` |
| Schema | list_tables | `{...}` |
| Schema | describe_table | `{...}` |
| Schema | list_indexes | `{...}` |
| Schema | list_constraints | `{...}` |
| Query | run_select | `{"sql":"SELECT...","params":[...]}` |
| DML | insert_row | `{"table":"...","values":{...},"confirm":false}` |
| DML | update_rows | `{"set":{},"where":{},"confirm":false}` |
| DML | delete_rows | `{"where":{},"confirm":false}` |
| DDL | create_table | `{"name":"t","columns":[...],"confirm":false}` |
| DDL | alter_table | `{"action":{"type":"add_column",...}}` |
| DDL | drop_table | `{"table":"t","confirm":false}` |
| DDL | create_index | `{"table":"t","columns":["c"],"confirm":false}` |
| DDL | drop_index | `{"name":"idx","confirm":false}` |

## Cliente MCP

### Claude Desktop (`~/Library/Application Support/Claude/claude_desktop_config.json`)
\`\`\`json
{
  "mcpServers": {
    "postgres-mcp": {
      "command": "node",
      "args": ["/path/to/postgres-mcp/dist/index.js"],
      "env": {
        "DATABASE_URL": "postgresql://user:pass@localhost:5432/db"
      }
    }
  }
}
\`\`\`

### Claude Code (`.claude/settings.json` ou via `claude mcp add`)
\`\`\`bash
claude mcp add postgres-mcp -- node /path/to/postgres-mcp/dist/index.js
\`\`\`

## Compatibilidade Postgres

Testado em CI contra Postgres 13, 14, 15, 16 (matrix automatica). Versoes anteriores nao garantidas.

## Tipos suportados

| Tipo | Status |
|---|---|
| uuid, text, varchar, integer, bigint, numeric, boolean | ✅ |
| date, timestamp, timestamptz | ✅ |
| json, jsonb | ✅ |
| text[], int[] | ✅ |
| bytea, interval | ✅ (best-effort) |
| enum (custom) | ✅ |
| Tipos geometricos, tsvector, pg_lsn | ⚠️ Nao testado |

## Limitacoes

- Dev/local apenas — sem suporte a producao ou multi-tenant
- Conexao a 1 banco por instancia (DATABASE_URL unica)
- Sem migrations / versionamento de schema
- DML/DDL com mutacao requerem `confirm: true` explicito (dry-run obrigatorio)

## Desenvolvimento

\`\`\`bash
npm test            # 375+ tests
npm run typecheck   # zero erros TS
npm run lint        # zero warnings
\`\`\`

## Licenca

[a definir — Internal use only? MIT? Apache 2.0?]
```

### Entregavel 2 — `tests/integration/e2e-smoke.test.ts`

**Setup:**
- `beforeAll`: `startPg('16')`; aplicar `scripts/seed.sql` (ja existe); set `DATABASE_URL`
- `afterAll`: `closePool` + `pg.stop`
- Helper `mcpCall(method, params): Promise<JsonRpcResponse>` que spawn server + envia JSON-RPC + le resposta + kill server (reuse spawn pattern de `server.test.ts`)

**Test cases (~10 chamadas):**
1. `tools/list` → 14 tools confirmados
2. `tools/call list_schemas {}` → array com `public` + `analytics`
3. `tools/call describe_table { table:'users' }` → schema correto do seed
4. `tools/call run_select { sql:'SELECT count(*) FROM users' }` → 5
5. `tools/call insert_row { table:'users', values:{...}, confirm:false }` → preview com warnings
6. `tools/call insert_row { confirm:true }` → executed + COUNT muda
7. `tools/call update_rows { ... confirm:true }` → affectedRows correto
8. `tools/call delete_rows { ... confirm:true }` → affectedRows correto
9. `tools/call create_table { name:'smoke_t', ... confirm:true }` → executed; describe_table confirma
10. `tools/call drop_table { table:'smoke_t', confirm:true }` → executed; describe_table → TABLE_NOT_FOUND

**Helper rationale:** evita 10 spawns separados — usar 1 unico spawn com pipe de multiplas mensagens (named pipe pattern do projeto). Tempo total da suite alvo <30s.

### Entregavel 3 — Cleanup selecionado de LOWs

**APLICAR (obrigatorio):**
1. **F03-E06 MED:** Regex `\s` em `validateColumnType` (`src/db/ddl-sql.ts:53`) — trocar `\s` por ` ` literal nos grupos de precisao. Test unit: `validateColumnType('numeric(\n10,\n2)')` agora throw.
2. **F02-E04 LOW #2:** `tests/unit/identifier.test.ts` — adicionar 3 testes (`'\0'`, `'\0abc'`, `'abc\0'` separadamente).
3. **F03-E06 LOW:** `src/tools/drop-table.ts:3-4` — merge imports duplicados de `catalog.js` em 1 linha.

**APLICAR (selecao):**
4. **F02-E05 LOW:** `update-rows` + `delete-rows` test de tabela inexistente — adicionar 1 test por arquivo (`TABLE_NOT_FOUND` via assertTableExists).
5. **F02-E04 LOW #1:** Test #6 dry-run-e2e nao prova erro real de DB — adicionar 1 test que insere row violando NOT NULL constraint em execute com `confirm:true`, prova rollback + state consistente.

**DEFERIDO (v1.x — registrar mas nao aplicar):**
6. F02-E04 LOW #3: `escapeIdent('   ')` doc — cosmetic, sem risco
7. F02-E05 LOW #4: `findRequiredColumns` em execute path — micro-otimizacao
8. F02-E05 LOW #5: Branch `?? 0` em rowCount — invariante runtime
9. F03-E06 LOW #3 (relkind partitioned): out-of-scope v1
10. Branches `ddl-sql.ts` 98.18% e `drop-table.ts` 85.71% — edge cases sem risco

---

## 4. Output Format

### Estrutura adicionada
```
README.md                            # NEW

tests/integration/
└── e2e-smoke.test.ts                # NEW

# Modificacoes de cleanup
src/db/ddl-sql.ts                    # MODIFY: regex \s → espaco literal
src/tools/drop-table.ts              # MODIFY: imports merge
tests/unit/identifier.test.ts        # MODIFY: + 3 tests de \0
tests/integration/db/dry-run-e2e.test.ts  # MODIFY: + 1 test de erro real (selecao)
tests/integration/tools/update-rows.test.ts  # MODIFY: + 1 test TABLE_NOT_FOUND
tests/integration/tools/delete-rows.test.ts  # MODIFY: + 1 test TABLE_NOT_FOUND
```

### Convencoes
- README em PT-BR + termos tecnicos em ingles
- Exemplos JSON-RPC sem indent para parear com comportamento real do servidor (1 linha)
- Tabela de tools em ordem alfabetica para parear com `tools/list` output
- e2e-smoke usa named pipe pattern (mesmo do `server.test.ts` smoke estendido)

---

## 5. Quality Criteria

### Build & lint
- [ ] `npm run typecheck` zero erros
- [ ] `npm run lint` zero warnings (incluindo regras de markdown se houver)
- [ ] README valido markdown (sem broken links internos)

### Tests
- [ ] `tests/integration/e2e-smoke.test.ts` >= 10 chamadas MCP via spawn — todas verdes
- [ ] Tempo da suite e2e-smoke < 30s
- [ ] +5 tests novos no cleanup (3 \0 + 2 TABLE_NOT_FOUND)
- [ ] +1 test obrigatorio do erro real em dry-run-e2e

### README acceptance
- [ ] Quickstart funciona em maquina nova (`docker compose up -d` + `npm install` + `npm run build && node dist/index.js`)
- [ ] Exemplo de Claude Desktop config valido JSON
- [ ] 14 tools listadas com 1 exemplo JSON-RPC cada
- [ ] Limitacoes documentadas honestamente

### Cleanup acceptance
- [ ] `validateColumnType('numeric(\n10,\n2)')` agora throw (regression test)
- [ ] `escapeIdent('\0')` rejeitado (test explicit)
- [ ] `drop-table.ts` so tem 1 import line de `catalog.js`
- [ ] `update-rows`/`delete-rows` tem test proprio de tabela inexistente

### Cobertura
- [ ] Cobertura global mantida >=78%
- [ ] Sem regredir nos modulos ja em 100%

---

## 6. Stop Conditions (minimo 5)

1. **README quickstart falha em maquina nova** — instrucoes nao reproduziveis. Parar e revisar.
2. **e2e-smoke test falha intermitentemente** — flakiness em spawn ou pipe. Investigar timeout.
3. **Regex fix de `validateColumnType` quebra tests existentes** — `numeric(10, 2)` (com 1 espaco) deve continuar passando.
4. **Cleanup gera regressao em algum dos 375 tests existentes** — fix esta errado.
5. **e2e-smoke leva >30s** — spawn pattern inadequado; refatorar para 1 server reusado entre chamadas.

---

## 7. Prohibitions

### Especificas a F04-E09
- ❌ Documentar tipos como suportados sem cobertura em FT22 (E07)
- ❌ README com exemplos JSON-RPC que nao funcionam (testar em smoke antes de documentar)
- ❌ Aplicar LOWs que mudam contrato publico (API breaks)
- ❌ Spawn server multiplas vezes em e2e-smoke (1 spawn, multiplas mensagens via pipe)
- ❌ Adicionar dependencias para markdown linting — keep it lean

### Globais (heranca)
- ❌ Default exports, console.log runtime, leak DATABASE_URL

---

## 8. Definition of Done

```bash
npm ci
npm run typecheck
npm run lint
npm run build

# Tests novos passing
npm run test:unit -- --run
PG_VERSION=16 npm run test:integration -- --run --no-file-parallelism

# Verificar e2e-smoke especificamente
PG_VERSION=16 npx vitest run tests/integration/e2e-smoke.test.ts --no-file-parallelism

# Tempo da suite e2e-smoke
# Target: < 30s
```

### Smoke manual do README quickstart
```bash
# Em diretorio limpo (clone fresh)
cd /tmp/postgres-mcp-test
git clone <repo>  # ou copia
cd postgres-mcp
docker compose up -d
docker compose exec -T postgres psql -U postgres_mcp -d postgres_mcp_dev < scripts/seed.sql
npm install
npm run build
echo '{"jsonrpc":"2.0","method":"tools/list","id":1}' | node dist/index.js | head -1
# Esperado: JSON-RPC valido com 14 tools

docker compose down -v
```

### Verificacao funcional
- [ ] e2e-smoke exercita 14 tools (todas as categorias)
- [ ] README documenta todas as 14 tools com exemplo
- [ ] Cleanup itens 1-5 aplicados + tests regression
- [ ] Itens 6-10 documentados como deferidos com justificativa

---

## Notas

- F04-E09 depende de F04-E07 (tipos suportados documentados no README) e F04-E08 (requestId em logs documentado no README opcional)
- README pode ser iterativo — primeira versao cobre fundamentos; v1.x amplia com tutorials e troubleshooting
- e2e-smoke e regression test definitivo — qualquer mudanca futura que quebre ponta-a-ponta e detectada aqui
- LOW cleanup e ato consciente de tech debt management — documentar TUDO que ficou deferido para v1.x
- F04-E09 conclui formalmente F04 e o PRD MUST v1 — release interno pronto
