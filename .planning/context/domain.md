# domain.md — Conceitos de Dominio: MCP + Postgres

## 1. O que e MCP (Model Context Protocol)

MCP e um protocolo aberto (JSON-RPC 2.0 sobre diferentes transports) criado pela Anthropic para padronizar a comunicacao entre LLMs (clientes) e sistemas externos (servidores). Um servidor MCP expoe **tools**, **resources** e **prompts** que o cliente descobre e invoca em tempo de execucao, sem necessidade de prompt engineering manual para cada integracao. Spec oficial: https://modelcontextprotocol.io/specification

---

## 2. Conceitos-chave do protocolo

### Tools
Funcoes invocaveis pelo cliente. Cada tool tem:
- `name` — identificador snake_case (ex.: `list_tables`)
- `description` — texto que o LLM usa para decidir quando chamar
- `inputSchema` — JSON Schema (draft 7) descrevendo os parametros
- `handler` — funcao que recebe `arguments` e retorna `content[]`

### Resources
Dados estaveis expostos como URIs legives (ex.: `postgres://schema/public/users`). O cliente pode ler (subscribe) sem invocar uma tool. Util para expor o schema inteiro como contexto de fundo. **Fora do escopo de F01, planejado para SHOULD.**

### Prompts
Templates de mensagem que o servidor pode oferecer ao cliente. Nao relevante para postgres-mcp v1.

### Transports
| Transport | Quando usar |
|---|---|
| **stdio** | Processo filho; cliente escreve em stdin, le de stdout. Simples, sem rede. **Usado neste projeto.** |
| HTTP/SSE | Servidor remoto; eventos via Server-Sent Events. **Fora do escopo v1.** |

---

## 3. Shape de uma chamada MCP

### Listagem de tools — `tools/list`
Requisicao (cliente -> servidor):
```json
{ "jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {} }
```
Resposta (servidor -> cliente):
```json
{
  "jsonrpc": "2.0", "id": 1,
  "result": {
    "tools": [
      {
        "name": "list_tables",
        "description": "Lista tabelas de um schema Postgres",
        "inputSchema": {
          "type": "object",
          "properties": { "schema": { "type": "string", "default": "public" } },
          "required": []
        }
      }
    ]
  }
}
```

### Invocacao de tool — `tools/call`
Requisicao:
```json
{
  "jsonrpc": "2.0", "id": 2,
  "method": "tools/call",
  "params": { "name": "list_tables", "arguments": { "schema": "public" } }
}
```
Resposta (sucesso):
```json
{
  "jsonrpc": "2.0", "id": 2,
  "result": {
    "content": [{ "type": "text", "text": "[{\"name\":\"users\",\"schema\":\"public\",\"type\":\"BASE TABLE\"}]" }],
    "isError": false
  }
}
```
Resposta (erro — usando `isError: true`, nao `error` no nivel JSON-RPC):
```json
{
  "jsonrpc": "2.0", "id": 2,
  "result": {
    "content": [{ "type": "text", "text": "INVALID_QUERY: apenas SELECT/EXPLAIN sao permitidos" }],
    "isError": true
  }
}
```

### Content blocks suportados
- `{ "type": "text", "text": "..." }` — mais comum; usar para JSON serializado
- `{ "type": "image", ... }` — nao relevante aqui
- `{ "type": "resource", ... }` — para resources embedados

### inputSchema e Zod
O `@modelcontextprotocol/sdk` aceita `inputSchema` como objeto JSON Schema puro. Para validacao em runtime, o padrao e definir o schema com `zod` e converter com `zod-to-json-schema` para expor no `tools/list`. A validacao dos argumentos da chamada tambem pode ser feita via `zod.parse()` antes de processar.

---

## 4. Postgres catalog: `information_schema` vs `pg_catalog`

### `information_schema`
- View padrao SQL (ISO), portavel entre SGBDs
- Abstrai detalhes internos do Postgres
- **Mais lento** em bancos com muitos objetos (joins internos sobre pg_catalog)
- Bom para: `columns`, `table_constraints`, `key_column_usage`, `referential_constraints`

### `pg_catalog`
- Tabelas internas do Postgres (`pg_class`, `pg_attribute`, `pg_index`, `pg_constraint`, etc.)
- **Mais rapido** — acesso direto sem camada de abstracao
- Necessario para: informacoes de index (`pg_index`, `pg_indexes`), OIDs, tipos exoticos, dados de sistema
- **Sempre qualificar com schema:** `pg_catalog.pg_class` (nunca `pg_class` nu, pois `search_path` pode interferir)

### Estrategia adotada em postgres-mcp
- `list_schemas`, `list_tables` — `information_schema` (portabilidade, simplicidade)
- `describe_table` (colunas, constraints) — `information_schema` + `pg_catalog` para tipos completos via `pg_attribute`
- `list_indexes` — `pg_indexes` + `pg_catalog.pg_index` (mais completo e rapido)
- `list_constraints` — `information_schema.table_constraints` + `key_column_usage` + `referential_constraints`

---

## 5. Padroes para DB MCP servers (read-only e mutacao com dry-run)

### Gate de seguranca em `run_select`
O server deve rejeitar qualquer statement que nao seja `SELECT`, `EXPLAIN`, ou `WITH ... SELECT` antes de enviar ao banco. Abordagens:
1. **Regex defensivo** — leve, sem dependencia extra; vulneravel a edge cases (strings com palavras-chave, comentarios)
2. **AST parser** (`libpg-query`) — robusto, parse real do SQL; binario nativo (~10 MB), precisa binding Node

A decisao entre as duas abordagens e delegada ao agente de design (FT09).

### Dry-run obrigatorio em mutacoes
Todas as tools de DML/DDL aceitam `confirm: boolean` (default `false`). Sem `confirm`, retornam preview (DDL gerado, `EXPLAIN`, estimated rows). Com `confirm: true`, executam de fato. Esse padrao evita execucoes acidentais pelo LLM.

### Entidades tipicas de um servidor MCP de banco
- `pool` — instancia unica de conexao, lifecycle ligado ao processo
- `catalog helpers` — funcoes de consulta de schema (reutilizadas por multiplas tools)
- `sql validator` — gate de seguranca para queries livres
- `error mapper` — converte `pg.DatabaseError` em `McpError` com codigo semantico
- `tool registry` — lista de tools registradas no servidor

### Codigos de erro semanticos sugeridos
| Codigo | Situacao |
|---|---|
| `INVALID_QUERY` | SQL rejeitado pelo validator |
| `QUERY_ERROR` | Erro de execucao Postgres (syntax, type mismatch) |
| `CONSTRAINT_VIOLATION` | Violacao de constraint (`pg.DatabaseError.code` 23xxx) |
| `TABLE_NOT_FOUND` | Tabela/schema inexistente |
| `CONNECTION_ERROR` | Falha ao obter conexao do pool |
| `TIMEOUT` | `statement_timeout` atingido |
