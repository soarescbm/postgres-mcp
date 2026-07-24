# stack.md — Documentacao Tecnica da Stack

## 1. @modelcontextprotocol/sdk (TypeScript)

**Versao atual estavel:** 1.12.x (maio 2026 — confirmar via `npm view @modelcontextprotocol/sdk version`)
**Repositorio:** https://github.com/modelcontextprotocol/typescript-sdk
**Instalacao:**
```
npm install @modelcontextprotocol/sdk
```

### Shape minimo de servidor stdio
```typescript
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
} from '@modelcontextprotocol/sdk/types.js'

const server = new Server(
  { name: 'postgres-mcp', version: '1.0.0' },
  { capabilities: { tools: {} } }
)

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'list_tables',
      description: 'Lista tabelas de um schema Postgres',
      inputSchema: {
        type: 'object',
        properties: { schema: { type: 'string', default: 'public' } },
        required: [],
      },
    },
  ],
}))

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params
  // despachar para handler correto
  return { content: [{ type: 'text', text: JSON.stringify(result) }] }
})

const transport = new StdioServerTransport()
await server.connect(transport)
```

### Imports ESM
O SDK usa extensoes `.js` nos imports internos (mesmo sendo `.ts` no source). Em Node 20 ESM, os imports do proprio codigo tambem precisam de extensao `.js` no path (ex.: `import { foo } from './foo.js'`).

### Zod + zod-to-json-schema (padrao recomendado)
Para manter o `inputSchema` sincronizado com a validacao runtime:
```
npm install zod zod-to-json-schema
```
Uso:
```typescript
import { z } from 'zod'
import { zodToJsonSchema } from 'zod-to-json-schema'

const ListTablesInput = z.object({
  schema: z.string().default('public'),
})

// inputSchema para tools/list:
const inputSchema = zodToJsonSchema(ListTablesInput, { $schemaKey: undefined })

// validacao no handler:
const parsed = ListTablesInput.parse(request.params.arguments)
```

### Tratamento de erros MCP
```typescript
import { McpError, ErrorCode } from '@modelcontextprotocol/sdk/types.js'

// Erro fatal (protocolo):
throw new McpError(ErrorCode.InvalidParams, 'schema nao pode ser vazio')

// Erro de tool (nao fatal — retorna isError: true):
return {
  content: [{ type: 'text', text: 'INVALID_QUERY: apenas SELECT/EXPLAIN permitidos' }],
  isError: true,
}
```

---

## 2. pg (node-postgres)

**Versao atual estavel:** 8.13.x
**Repositorio:** https://github.com/brianc/node-postgres
**Instalacao:**
```
npm install pg
npm install --save-dev @types/pg
```

### Pool config recomendada para postgres-mcp
```typescript
import { Pool } from 'pg'

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: Number(process.env.POOL_MAX ?? 5),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
})
```

### statement_timeout via connection string
Metodo 1 — via `options` na connection string (aplica por sessao ao conectar):
```
DATABASE_URL=postgresql://user:pass@host:5432/db?options=-c%20statement_timeout%3D10000
```
Nota: o valor deve estar em milissegundos (`10000` = 10 s). A URL encoding de `=` e `%3D` e de espaco e `%20`.

Metodo 2 — via event `connect` no pool (mais explicito):
```typescript
pool.on('connect', (client) => {
  client.query(`SET statement_timeout = ${STATEMENT_TIMEOUT_MS}`)
})
```

### search_path via connection string
```
DATABASE_URL=postgresql://user:pass@host:5432/db?options=-c%20search_path%3Dpublic
```
Para queries que tocam `pg_catalog`, sempre qualificar o schema no SQL mesmo com search_path configurado.

### Query parametrizada (previne SQL injection)
```typescript
const result = await pool.query<{ name: string }>(
  'SELECT table_name AS name FROM information_schema.tables WHERE table_schema = $1',
  [schema]
)
// result.rows: Array<{ name: string }>
// result.fields: Array<{ name: string, dataTypeID: number }>
// result.rowCount: number | null
```
Nunca concatenar valores do usuario diretamente no SQL.

### Fechamento correto do pool (evitar hanging process)
```typescript
process.on('SIGINT', async () => {
  await pool.end()
  process.exit(0)
})
process.on('SIGTERM', async () => {
  await pool.end()
  process.exit(0)
})
```
`pool.end()` aguarda queries em voo terminarem (com timeout). Sem essa chamada, o processo fica suspenso indefinidamente.

### Type parsers customizados
```typescript
import { types } from 'pg'

// int8 (OID 20) — por padrao vira string; converter para number (cuidado com overflow >2^53):
types.setTypeParser(20, (val) => parseInt(val, 10))

// Ou manter como string e serializar manualmente se precisar BigInt.
```

---

## 3. vitest

**Versao atual estavel:** 3.x
**Instalacao:**
```
npm install --save-dev vitest @vitest/coverage-v8
```

### vitest.config.ts para ESM + TypeScript
```typescript
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      reporter: ['text', 'lcov'],
      thresholds: { lines: 70, functions: 70 },
    },
  },
})
```

### @testcontainers/postgresql — integration tests
```
npm install --save-dev testcontainers @testcontainers/postgresql
```
Padrao de uso por suite:
```typescript
import { PostgreSqlContainer } from '@testcontainers/postgresql'
import { beforeAll, afterAll } from 'vitest'

let container: StartedPostgreSqlContainer

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:16-alpine').start()
  process.env.DATABASE_URL = container.getConnectionUri()
}, 60_000) // timeout alto para pull da imagem

afterAll(async () => {
  await container.stop()
})
```
Requisito: Docker rodando localmente.

---

## 4. TypeScript strict para Node 20 ESM

### tsconfig.json recomendado
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "lib": ["ES2022"],
    "outDir": "dist",
    "rootDir": "src",
    "strict": true,
    "noImplicitAny": true,
    "strictNullChecks": true,
    "noUncheckedIndexedAccess": true,
    "esModuleInterop": true,
    "forceConsistentCasingInFileNames": true,
    "skipLibCheck": true,
    "declaration": true,
    "declarationMap": true,
    "sourceMap": true
  },
  "include": ["src"],
  "exclude": ["node_modules", "dist"]
}
```

**Notas criticas:**
- `"module": "NodeNext"` + `"moduleResolution": "NodeNext"` e obrigatorio para Node 20 ESM nativo
- `"type": "module"` no `package.json` e necessario
- Todos os imports relativos precisam da extensao `.js` (mesmo em `.ts`): `import { pool } from './pool.js'`
- `noUncheckedIndexedAccess: true` — acesso a array por indice retorna `T | undefined`; pode exigir guards

### package.json essencial
```json
{
  "type": "module",
  "engines": { "node": ">=20.0.0" },
  "main": "dist/index.js",
  "scripts": {
    "build": "tsc",
    "dev": "tsx watch src/index.ts",
    "test": "vitest run",
    "test:watch": "vitest",
    "test:coverage": "vitest run --coverage",
    "lint": "eslint .",
    "typecheck": "tsc --noEmit"
  }
}
```

---

## 5. ESLint flat config com @typescript-eslint

**Versao atual:** eslint 9.x + typescript-eslint 8.x
**Instalacao:**
```
npm install --save-dev eslint typescript-eslint
```

### eslint.config.js (flat config)
```javascript
import tseslint from 'typescript-eslint'

export default tseslint.config(
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-console': 'error', // forcas uso de stderr; ver pitfalls.md
    },
    ignores: ['dist/', 'node_modules/'],
  }
)
```

**Nota:** Com ESLint 9 flat config, o arquivo deve ser `eslint.config.js` (ou `.mjs`). Nao usar `.eslintrc.*` (formato legado).

---

## 6. tsx (dev runner)

`tsx` executa TypeScript diretamente via esbuild, sem build step. Usado em `npm run dev`.
```
npm install --save-dev tsx
```
Para scripts pontuais: `npx tsx src/index.ts`.

---

## 7. Variaveis de ambiente esperadas

| Variavel | Obrigatoria | Default | Descricao |
|---|---|---|---|
| `DATABASE_URL` | Sim | — | Connection string completa do Postgres |
| `POOL_MAX` | Nao | `5` | Maximo de conexoes no pool |
| `STATEMENT_TIMEOUT_MS` | Nao | `10000` | Timeout de queries em ms |
| `LOG_LEVEL` | Nao | `info` | Nivel de log (info, warn, error) |
