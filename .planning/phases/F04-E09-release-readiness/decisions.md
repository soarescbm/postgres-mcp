# decisions.md — F04-E09 Release Readiness

> Herda D01-D81 (F01 + F02 + F03 + F04-E07 + F04-E08). Aqui D82-D86 especificas a F04-E09.

## D82 — README em PT-BR + termos tecnicos em ingles (mesmo padrao do projeto)
- **Opcoes:**
  - (a) README em ingles (usual em projetos OSS)
  - (b) README bilingue
  - (c) README em PT-BR + termos tecnicos em ingles
- **Escolha:** (c)
- **Justificativa:** projeto e PT-BR per `.planning/config.json`; usuario primario fala PT; termos tecnicos (CLI, MCP, dry-run, etc.) em ingles seguem convencao
- **Trade-off:** menos discoverable internacionalmente — aceitavel para release interno
- **Reversivel:** sim — traducao para ingles e refactor mecanico

## D83 — e2e-smoke como integration test (nao bash script)
- **Opcoes:**
  - (a) Bash script `scripts/smoke.sh` rodando docker + curl + asserts
  - (b) Integration test `tests/integration/e2e-smoke.test.ts` no vitest
- **Escolha:** (b)
- **Justificativa:** reproducivel via `npm test`; integra com CI naturalmente; sem dependencia de docker compose externo (Testcontainers); asserts em TS sao mais expressivos
- **Trade-off:** menos "smoke real" (no sentido manual) — mas o teste reproduz exatamente o caminho do cliente
- **Reversivel:** sim — adicionar bash script paralelo seria trivial

## D84 — Spawn server 1 vez + pipe multiplas mensagens em e2e-smoke
- **Opcoes:**
  - (a) Spawn novo server por chamada (10 spawns)
  - (b) 1 spawn + named pipe + multiplas mensagens em sequencia
- **Escolha:** (b)
- **Justificativa:** 10 spawns = ~10s overhead + complexidade; 1 spawn com pipe = ~1s + simples
- **Trade-off:** estado compartilhado entre chamadas (server nao "esquece" entre tools/call) — isso e FIEL ao cliente MCP real
- **Reversivel:** sim

## D85 — Cleanup selecionado em 3 categorias (obrigatorio + selecao + deferido)
- **Opcoes:**
  - (a) Aplicar TODOS os LOWs (10+ itens)
  - (b) Aplicar selecao + documentar deferidos
- **Escolha:** (b)
- **Justificativa:** triagem de tech debt e parte do release engineering; aplicar tudo aumenta surface area de risco; deferidos sao registrados explicitamente em decisions.md (este arquivo)
- **Categorias:**
  - **Obrigatorio (3):** regex `\s` (F03-E06 MED), `\0` test cases (F02-E04 LOW #2), imports duplicados (F03-E06 LOW)
  - **Selecao (2):** TABLE_NOT_FOUND test em update/delete (F02-E05 LOW), erro real em dry-run-e2e (F02-E04 LOW #1)
  - **Deferido (5):** doc cosmetic (`escapeIdent('   ')`), micro-otimizacoes (`findRequiredColumns` em execute path), invariantes runtime (`?? 0`), out-of-scope v1 (partitioned tables), branches de edge case
- **Reversivel:** sim — itens deferidos podem subir para "selecao" em v1.x

## D86 — README documenta apenas o que existe e funciona
- **Escolha:** README **NAO** lista features deferidas para v1.x; apenas o que esta em v1
- **Justificativa:** evita promessas que confundem usuarios; "Limitacoes conhecidas" e secao explicita do que NAO esta presente
- **Trade-off:** README precisa ser atualizado em cada release — aceitavel
- **Reversivel:** sim

---

## Alternativas descartadas

| Alternativa | Por que descartada |
|---|---|
| README em ingles | Projeto e PT-BR; usuario primario fala PT |
| Smoke script bash | Menos reproducivel; difere do test integration |
| Spawn server por chamada em e2e-smoke | Overhead desnecessario (~10s) |
| Aplicar todos os 10+ LOWs | Surface area de risco; deferidos sao documentados |
| README como auto-generated | Documentacao gerada por codigo (e.g., from Zod schemas) — pode virar v1.x; agora keep it simple |
| Mkdocs / Docusaurus | Out-of-scope; README.md basta |

## Decisoes deferidas (v1.x)

- Tutorials passo-a-passo no README (post v1.0)
- Auto-generation de README.md a partir de Zod schemas + JSDoc
- Versao em ingles do README
- Bash smoke script paralelo ao integration test
- Aplicacao dos LOWs deferidos: `escapeIdent('   ')` doc, `findRequiredColumns` em execute path, branches `?? 0`
- Suporte a tabelas particionadas em `drop_table.tryGetTableOid`
- Custom enum types como MUST (atualmente SHOULD)
- Architecture decision records (ADRs) extraidos de `decisions.md` por epic

## Riscos abertos

- **README desincronizado com codigo** — se F04 adicionar tools (improvavel) ou mudar API (improvavel), README precisa update. Mitigacao: smoke test puxa de `tools/list` real
- **e2e-smoke flaky** — depende de timing entre spawn/pipe/kill; testcontainers podem ter cold-start em CI. Mitigacao: aumentar timeouts conservadoramente (15s por test) e `--no-file-parallelism`
- **Cleanup do regex `\s`** — pode quebrar caso de uso valido de tipo com espacos (`'timestamp with time zone'`). Verificar: o tipo tem espacos FORA dos parens, regex `[a-zA-Z0-9_ ]*` ja cobre. Mudanca afeta so o **conteudo dos parens** — `numeric(10, 2)` (com espaco simples) deve continuar funcionando se mantermos ` ` literal
- **`28P01` integration test flaky** (de F04-E08) — depende de tentar password errada em testcontainer. Documentar como "best-effort, OK skipar se ambiente nao cooperar"
- **Repo nao e git** — README assume `git clone` no quickstart; se mantermos sem git, mudar para "extract zip" ou similar
