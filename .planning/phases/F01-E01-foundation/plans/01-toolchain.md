# Plan 01 — Toolchain & Repository Setup

**Wave:** W1 (sequencial — base de tudo)
**Feature(s) cobertas:** FT01 (Bootstrap TypeScript + scripts)
**Spec sections:** §3 regras (`console.log` proibido); §4 Output Format (files top-level); §5 Quality (typecheck/lint/build); §7 Prohibitions; §8 DoD (commands `npm`)
**Decisoes aplicadas:** D02 (ESM), D03 (tsc puro), D04 (tsconfig), D14 (versoes), D15 (eslint flat), D16 (`noUncheckedIndexedAccess`)
**Dependencias:** nenhuma
**Saidas que P02-P04 consomem:** `package.json`, `tsconfig.json`, scripts `npm`, lint/format configurados, `.env.example`

## Required Context
- `.planning/phases/F01-E01-foundation/spec.md` — §4, §5, §7
- `.planning/phases/F01-E01-foundation/decisions.md` — D02, D03, D04, D14, D15, D16
- `.planning/context/stack.md` — tsconfig recomendado, exemplo de eslint flat config, scripts vitest

---

## T01-1 — Package, dependencies, .gitignore

**Files (3):** `package.json`, `.gitignore`, `.editorconfig`

**Actions (6):**
1. `npm init -y`; ajustar `package.json` para `"type": "module"`, `engines: { node: ">=20" }`, autor/licenca/description, `main` apontando para `dist/index.js`, `bin` opcional para `postgres-mcp` apontando para `dist/index.js`
2. Validar versao atual com `npm view @modelcontextprotocol/sdk version` e fixar major em runtime deps: `@modelcontextprotocol/sdk@^<major>`, `pg@^8.13`, `zod@^3.23`, `zod-to-json-schema@^3`
3. Dev deps: `typescript@^5.4`, `vitest@^2`, `@vitest/coverage-v8`, `@testcontainers/postgresql@^10`, `tsx`, `eslint@^9`, `@typescript-eslint/parser@^8`, `@typescript-eslint/eslint-plugin@^8`, `prettier`, `@types/node@^20`, `@types/pg@^8`
4. Scripts: `build` (`tsc`), `dev` (`tsx watch src/index.ts`), `start` (`node dist/index.js`), `typecheck` (`tsc --noEmit`), `lint` (`eslint .`), `lint:fix` (`eslint . --fix`), `format` (`prettier --write .`), `test` (`vitest run`), `test:unit` (`vitest run tests/unit`), `test:integration` (`vitest run tests/integration`), `test:coverage` (`vitest run --coverage`)
5. `.gitignore`: `node_modules/`, `dist/`, `.env`, `.env.local`, `*.log`, `coverage/`, `.planning/pwdev-audit.db*`, `.DS_Store`, `*.tsbuildinfo`
6. `.editorconfig`: `root = true`, `indent_style=space`, `indent_size=2`, `charset=utf-8`, `end_of_line=lf`, `insert_final_newline=true`, `trim_trailing_whitespace=true`

**Acceptance:**
- [ ] `npm install` exit 0
- [ ] `package.json` JSON valido
- [ ] `npm audit` sem vulnerabilidades de severidade `high` ou maior
- [ ] Engines aceita Node 20+

---

## T01-2 — tsconfig + .env.example

**Files (2):** `tsconfig.json`, `.env.example`

**Actions (3):**
1. `tsconfig.json`: `module: NodeNext`, `moduleResolution: NodeNext`, `target: ES2022`, `outDir: dist`, `rootDir: src`, `strict: true`, `noUncheckedIndexedAccess: true`, `verbatimModuleSyntax: true`, `resolveJsonModule: true`, `esModuleInterop: true`, `skipLibCheck: true`, `forceConsistentCasingInFileNames: true`, `declaration: true`, `sourceMap: true`
2. `include: ["src/**/*"]`, `exclude: ["node_modules", "dist", "tests"]` (tests com config separada via vitest)
3. `.env.example`:
   ```
   # Postgres connection (obrigatorio)
   DATABASE_URL=postgresql://user:pass@localhost:5432/dbname
   # Tamanho maximo do pool (default 5)
   POOL_MAX=5
   # Timeout de statement em ms (default 10000)
   STATEMENT_TIMEOUT_MS=10000
   # Nivel de log (info|warn|error) - default info
   LOG_LEVEL=info
   ```

**Acceptance:**
- [ ] `npx tsc --noEmit` exit 0 (mesmo sem `src/` ainda — tsconfig valido)
- [ ] `.env.example` documenta as 4 variaveis previstas

---

## T01-3 — eslint flat + prettier + vitest config

**Files (3):** `eslint.config.js`, `.prettierrc`, `vitest.config.ts`

**Actions (4):**
1. `eslint.config.js` (flat): import `@typescript-eslint/parser` + plugin; rules: `no-console: ['error', { allow: ['warn', 'error'] }]`, `@typescript-eslint/no-explicit-any: error`, `@typescript-eslint/no-unused-vars: ['error', { argsIgnorePattern: '^_' }]`, `import/no-default-export: error` (via plugin ou regra inline com `selector` AST); ignore `dist/`, `node_modules/`, `coverage/`
2. `.prettierrc`: `{ "singleQuote": true, "semi": true, "trailingComma": "all", "printWidth": 100, "tabWidth": 2, "endOfLine": "lf" }`
3. `vitest.config.ts`: `test.environment: 'node'`, `test.include: ['tests/**/*.test.ts']`, `test.coverage: { provider: 'v8', include: ['src/**'], exclude: ['src/**/*.test.ts'], reporter: ['text', 'html'] }`, `test.testTimeout: 30000`, `test.hookTimeout: 30000` (para Testcontainers)
4. Smoke do toolchain: `npm run lint` (sem src ainda — passa), `npm run typecheck` (passa), `npm run test` (reporta zero testes, exit 0)

**Acceptance:**
- [ ] `npm run lint` exit 0
- [ ] `npm run typecheck` exit 0
- [ ] `npm run test` exit 0 (sem testes ainda)
- [ ] Adicionar `console.log` temporario em arquivo `.ts` faz `lint` falhar (validar e remover)

---

## Stop conditions herdadas (spec §6)
- Se algum pacote de D14 nao resolver na versao prevista, parar, atualizar `decisions.md` D14 com a versao real, seguir
- Se `eslint flat config` nao suportar `import/no-default-export` no plugin atual, usar regra `no-restricted-syntax` com selector AST (`ExportDefaultDeclaration`) — documentar
