# Plan 05 — Registry + Smoke Test Update

**Wave:** W3 (sequencial; depende de P01, P02, P03 e P04)
**Features cobertas:** integracao final
**Spec sections:** §4 (tools/index.ts populado); §5 smoke MCP; §8 DoD ponta-a-ponta
**Decisoes aplicadas:** D07 (barrel pattern — heranca F01-E01)
**Dependencias:** todas as plans anteriores done

## Required Context
- `.planning/phases/F01-E02-schema-tools/spec.md` — §4, §5, §8
- `src/tools/index.ts`, `tests/integration/server.test.ts` (atual de F01-E01)
- Os 5 arquivos `src/tools/*.ts` recem-criados

---

## T05-1 — Registry + Smoke + Coverage final

**Files (2):** `src/tools/index.ts` (modify), `tests/integration/server.test.ts` (extend)

**Actions (5):**
1. Em `src/tools/index.ts`: importar `tool` de cada um dos 5 arquivos novos como aliases (`import { tool as listSchemas } from './list-schemas.js'`, etc.); popular `export const tools: ToolDef[] = [listSchemas, listTables, describeTable, listIndexes, listConstraints]` em ordem alfabetica para output consistente em `tools/list`
2. Em `tests/integration/server.test.ts`: adicionar segundo `it()` ou estender o existente para: (a) `tools/list` retorna `result.tools.length === 5`; (b) cada tool tem `name`, `description` (>=10 chars), `inputSchema.type === 'object'`; (c) os 5 nomes esperados estao presentes
3. Test adicional: `tools/call` com `name: 'list_schemas'` em um Postgres real (precisa de Testcontainer no smoke test agora — alternativa: usar um Postgres em memoria/mock; **decisao pragmatica:** usar o helper `startPg` para garantir consistencia, custo extra ~5s)
4. Adicionar ao test: chamar `tools/call name: 'list_schemas' arguments: {}` e verificar que `result.content[0].text` parseia como JSON array contendo `{ name: 'public' }`
5. Rodar final: `npm run typecheck && npm run lint && npm run build && PG_VERSION=16 npm run test:coverage` — verificar cobertura `src/tools/` >=70% e gate global >=60%

**Acceptance:**
- [ ] `tools/list` retorna 5 tools com inputSchema valido
- [ ] `tools/call list_schemas` retorna JSON com `public`
- [ ] Cobertura `src/tools/` >=70%; gate global >=60%
- [ ] `npm run build` gera `dist/` com as 5 tools
- [ ] Smoke test final: `node dist/index.js` responde a `tools/list` com 5 tools (sem precisar de DB; `tools/list` nao toca pool)

---

## Stop conditions herdadas (spec §6)
- Se cobertura `src/tools/` ficar abaixo de 70%, parar e identificar arquivos com lacunas (provavelmente integration tests faltando casos)
- Se algum tool tiver `inputSchema` que o SDK rejeita (em `tools/list`), parar e investigar o adapter zod-to-json-schema (talvez `target: 'openApi3'` ou conversao manual)
