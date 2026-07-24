# decisions.md — F01-E01 Project Foundation

> Decisoes arquiteturais do design phase. Cada uma tem um `D##` estavel para referenciar em PRs e reviews.

## D01 — Estrutura de diretorios: domain split
- **Opcoes:** flat `src/`; domain split (`src/db/`, `src/tools/`); hexagonal/layered
- **Escolha:** domain split — `src/db/`, `src/tools/`, mais arquivos top-level (`server.ts`, `env.ts`, `log.ts`, `index.ts`, `types.ts`)
- **Justificativa:** matches a estrutura ja prescrita em `CLAUDE.md` secao 5; permite crescer (mais tools, mais helpers de db) sem refactor; familiar
- **Trade-off:** mais arquivos pequenos vs um `src/` flat
- **Reversivel:** sim (refactor mecanico)

## D02 — Module system: ESM (`"type": "module"`)
- **Opcoes:** ESM, CJS
- **Escolha:** ESM com NodeNext
- **Justificativa:** Node 20+ suporta ESM nativo; `@modelcontextprotocol/sdk` distribui ESM; menos friccao a longo prazo
- **Trade-off:** imports precisam de extensao `.js` (mesmo importando arquivos `.ts`); algumas libs CJS antigas exigem default import dance
- **Reversivel:** custoso (re-escrever imports e configs)

## D03 — Build tool: `tsc` puro
- **Opcoes:** `tsc`; `tsup` (esbuild); `unbuild`
- **Escolha:** `tsc`
- **Justificativa:** servidor stdio nao precisa de bundling; entry simples; menos complexidade de toolchain
- **Trade-off:** `dist/` com multiplos arquivos vs single bundle (irrelevante para uso local)
- **Reversivel:** facil migrar para `tsup` em v1.x

## D04 — tsconfig
- **Escolha:** `module: NodeNext`, `moduleResolution: NodeNext`, `target: ES2022`, `strict: true`, `noUncheckedIndexedAccess: true`, `verbatimModuleSyntax: true`
- **Justificativa:** Node 20+ suporta ES2022 nativamente; NodeNext alinha com ESM (vide `.planning/context/stack.md`); `noUncheckedIndexedAccess` previne bugs sutis (vide `pitfalls.md` item 13)
- **Trade-off:** imports relativos precisam de extensao `.js`; `rows[0]` vira `T | undefined` (mais checks)
- **Reversivel:** sim

## D05 — Pool: lazy singleton via `getPool()`
- **Opcoes:** lazy singleton; eager init no boot; DI container
- **Escolha:** lazy singleton (modulo armazena pool em variavel `let`; primeira chamada cria)
- **Justificativa:** evita conexao desnecessaria em comandos que nao tocam DB (ex.: `tools/list`); testes injetam pool override via export do modulo (`setPoolForTests`) ou via `process.env.DATABASE_URL` apontando para Testcontainer
- **Trade-off:** primeira chamada paga ~100ms de connect
- **Reversivel:** sim

## D06 — `statement_timeout`: via `PoolConfig.options` (server-side startup)
- **Opcoes:**
  - URL options query param (`?options=-c statement_timeout=10000`)
  - `PoolConfig.options` string (pg API field)
  - SET por nova conexao (`pool.on('connect')`)
  - SET LOCAL em cada query
- **Escolha:** `PoolConfig.options = '-c statement_timeout=${env.statementTimeoutMs}'`
- **Justificativa:** aplicado server-side no startup de cada conexao; nao requer queries adicionais; sem chain-of-queries warning do pg 8.x; sem injection (valor vem de env.ts validado como inteiro positivo)
- **Trade-off:** nenhum significativo
- **Reversivel:** sim
- **Revisado em execucao 2026-05-17 (P03):** abordagem original (`pool.on('connect')` + `SET $1::int`) falhou por dois motivos: (a) Postgres `SET` nao aceita parameter binding (`$1`) -> 42601 syntax error; (b) chain-of-queries triggou pg@8 deprecation warning. `PoolConfig.options` resolve ambos sem custos.

## D07 — Tool registration: barrel pattern em `src/tools/index.ts`
- **Opcoes:** registry central com array literal; barrel; auto-discovery
- **Escolha:** barrel — cada tool exporta `tool: ToolDef`; `tools/index.ts` re-exporta como array `export const tools: ToolDef[] = [/* ... */]`
- **Justificativa:** adicionar tool = criar arquivo + 1 import em `index.ts`; sem magia; refactor-friendly
- **Trade-off:** uma linha de manutencao por tool
- **Reversivel:** facil refactor

## D08 — Input schema: `zod` + `zod-to-json-schema`
- **Opcoes:** JSON Schema literal; Zod com conversao
- **Escolha:** Zod
- **Justificativa:** tipos TS gerados automaticamente do schema; validacao runtime gratis; padrao na comunidade MCP TS; researcher recomendou
- **Trade-off:** +2 deps (zod, zod-to-json-schema); leve overhead no boot
- **Reversivel:** possivel mas custoso (re-escrever todos os schemas)

## D09 — Logger em F01-E01: stub `src/log.ts`
- **Opcoes:** trazer FT23 completo; usar `console.error` direto; stub com API estavel
- **Escolha:** stub com API estavel — `log.info(msg, fields?)`, `log.warn(...)`, `log.error(...)` escrevem JSON em stderr; **sem** niveis configuraveis nem correlation ainda
- **Justificativa:** call sites ficam estaveis; FT23/F04 substitui apenas a implementacao
- **Trade-off:** menos features ate F04 (sem niveis configuraveis, sem child loggers)
- **Reversivel:** sim (substituicao em FT23)

## D10 — Erros do pg: wrap no boundary via `wrapDbError` (stub)
- **Opcoes:** throw `McpError` direto nas tools; helper centralizado
- **Escolha:** helper `wrapDbError` em `src/db/errors.ts` — stub que mapeia 1-2 codes ja em F01-E01; mapping completo em FT24/F04
- **Justificativa:** tools nao precisam conhecer SQLSTATE; centralizacao previne inconsistencias
- **Trade-off:** uma indirection extra
- **Reversivel:** sim (expansao incremental)

## D11 — Layout de testes: `tests/{unit,integration,helpers}`
- **Opcoes:** co-located com source; separados em `tests/`
- **Escolha:** separados
- **Justificativa:** scripts `test:unit` / `test:integration` claros; CI filtra facil; integration nao acopla com co-localizacao
- **Trade-off:** caminhos longos em imports relativos (mitigado por `vitest.config` paths)
- **Reversivel:** mover arquivos e ajustar config

## D12 — Testcontainers: container por suite (`beforeAll` / `afterAll`)
- **Opcoes:** por-test (lento); por-suite; singleton + rollback
- **Escolha:** por-suite — `beforeAll` sobe Postgres; `afterAll` derruba; `beforeEach` em testes que precisam reset usa `TRUNCATE` ou recria schema
- **Justificativa:** balanco: ~15s de setup amortizado em ~5-10 testes por suite
- **Trade-off:** isolation depende de TRUNCATE/setup correto entre testes
- **Reversivel:** pode migrar para singleton+rollback em F04 se for muito lento no CI

## D13 — Validacao de env: modulo `src/env.ts`
- **Justificativa:** centraliza leitura de `DATABASE_URL` (obrigatoria), `POOL_MAX`, `STATEMENT_TIMEOUT_MS`; falha cedo com mensagem clara em stderr; tipado
- **Trade-off:** +1 arquivo
- **Reversivel:** sim

## D14 — Versoes adotadas (atualizado em execucao P01 — 2026-05-17)
| Pacote | Adotado | Notas |
|---|---|---|
| `@modelcontextprotocol/sdk` | `^1.29.0` | confirmado via `npm view` |
| `pg` | `^8.20.0` | |
| `zod` | `^3.23.8` | mantido em v3 (v4 saiu mas zod-to-json-schema 3 e ancorado em v3) |
| `zod-to-json-schema` | `^3.25.2` | |
| `typescript` | `^6.0.3` | bump major vs proposta original (5.4) |
| `vitest` | `^4.1.6` | bump major (saltou para 4 desde a proposta v2/v3) |
| `@vitest/coverage-v8` | `^4.1.6` | |
| `@testcontainers/postgresql` | `^11.14.0` | bump major 10→11 |
| `tsx` | `^4.22.1` | |
| `eslint` | `^10.4.0` | bump major vs proposta (era v9) |
| `typescript-eslint` (meta) | `^8.59.3` | substituiu parser + plugin separados; expõe helper `tseslint.config()` |
| `prettier` | `^3.8.3` | |
| `@types/node` | `^25.8.0` | Node 26 compat |
| `@types/pg` | `^8.20.0` | |
- **Reversivel:** sim — `package-lock` permite update controlado

## D15 — ESLint flat config (`eslint.config.js`)
- **Opcoes:** legacy `.eslintrc.json`; flat config
- **Escolha:** flat config
- **Justificativa:** padrao a partir do eslint v9; menos arquivos; researcher recomendou
- **Trade-off:** plugins antigos podem nao suportar — risco testavel no FT01
- **Reversivel:** sim (fallback para legacy com env var)

## D16 — `noUncheckedIndexedAccess` ligado
- **Justificativa:** evita bugs sutis com `rows[0]` (vira `T | undefined`); `pitfalls.md` item 13 alerta
- **Trade-off:** mais defensive code (`if (row !== undefined)` ou `!`)
- **Reversivel:** sim (flag tsconfig)

---

## Alternativas descartadas (resumo)
| Alternativa | Por que descartada |
|---|---|
| CJS modules | ESM e padrao do SDK TS; CJS gera atrito de imports |
| `tsup`/`esbuild` bundling em F01 | Server stdio nao precisa bundle agora |
| JSON Schema literal | Zod oferece tipos TS + validacao runtime de graca |
| Co-located tests | Filtragem unit/integration menos clara nos scripts |
| URL options para `statement_timeout` | Escape fragil; `pool.on('connect')` mais legivel |
| Logger completo em F01 | Stub mantem API; FT23 substitui sem refactor |
| Auto-discovery de tools | Magia em troca de pouca economia |
| `tsx` em producao | `tsx` so em dev (watch); producao roda `dist/` puro |

## Decisoes deferidas
- Logger structured features completas (niveis, child, redaction): **FT23 / F04**
- Mapping completo `pg.code -> McpError code`: **FT24 / F04**
- Matriz Postgres 13/14/15: **FT21 / F04** (16 ja em F01-E01)
- Tool result content format (text content block JSON-stringify vs structured): definir na **primeira tool real (F01-E02 FT04 list_schemas)**
- Schema queries usar `information_schema` vs `pg_catalog`: definir por tool no design de F01-E02

## Riscos herdados do discovery (ainda abertos)
- Binding `libpg-query` em darwin-arm64 — relevante so a partir do FT09 (E03), mas verificar disponibilidade durante o `npm install` do FT01
- Versao exata do `@modelcontextprotocol/sdk` — pinar apos `npm view` no FT01
