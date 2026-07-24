# decisions.md — F04-E07 Test Matrix

> Herda D01-D70 (F01 + F02 + F03). Aqui D71-D74 especificas a F04-E07.

## D71 — F04 dividido em 3 epics (E07 + E08 + E09)
- **Opcoes:**
  - (a) 2 epics conforme roadmap original (E07 Test Matrix + E08 Reliability)
  - (b) 3 epics (E07 + E08 audit + E09 release readiness novo)
- **Escolha:** (b)
- **Justificativa:** FT23 (Logger) e FT24 (Error mapping) ja foram entregues em F01-E01/E03 + extensoes em F02/F03. E08 agora e auditoria/extensao em vez de feature nova. Smoke ponta-a-ponta + README sao exit criteria de F04 sem FT explicito — precisam de E09 dedicado para release readiness + cleanup de LOWs acumulados.
- **Trade-off:** F04 vira 3 phase folders em vez de 2; ganho em clareza
- **Reversivel:** sim

## D72 — Slug pattern `F04-E07-test-matrix` + `F04-E08-reliability-audit` + `F04-E09-release-readiness`
- **Escolha:** manter prefixo `F04-EXX-` consistente com phases anteriores. "audit" e "readiness" sinalizam natureza (consolidacao + cleanup) em vez de feature nova
- **Reversivel:** sim

## D73 — CI via GitHub Actions com `strategy.matrix.pg_version: [13,14,15,16]`
- **Opcoes:**
  - (a) Script bash local `npm run test:matrix` rodando 4 vezes sequencial
  - (b) GitHub Actions com matrix paralela
- **Escolha:** (b) — `.github/workflows/ci.yml` com `strategy.matrix`
- **Justificativa:** paralelismo de 4 versoes em <10min total; integracao natural com PRs; cache de Docker images
- **Trade-off:** repo precisa estar em GitHub (nao e git ainda — cria arquivo agora, ativa quando `git init` + push)
- **Reversivel:** sim — runner pode mudar (CircleCI, GitLab CI) mantendo logica

## D74 — FT22 round-trip em arquivo unico parametrizado por `it.each`
- **Opcoes:**
  - (a) 17 arquivos test (1 por tipo)
  - (b) 1 arquivo com `it.each(TYPE_CASES)` 17 casos
- **Escolha:** (b) — `tests/integration/types/round-trip.test.ts`
- **Justificativa:** menos boilerplate; `TYPE_CASES` documenta inventario em 1 lugar; rapido de adicionar tipo novo (1 entrada no array vs 1 arquivo)
- **Trade-off:** 1 falha em tipo X nao isolavel — vitest reporta `should round-trip ${pgType}` claramente, suficiente
- **Reversivel:** sim — split posterior trivial

## D75 — `it.skip` condicional por versao para SHOULD types
- **Escolha:** se um tipo SHOULD falha em PG 13/14, usar `it.skipIf(process.env.PG_VERSION === '13')` ou similar; comentario obrigatorio explicando incompatibilidade
- **Justificativa:** alguns tipos (e.g., `pg_lsn`, geometric) tem suporte instavel em PG antigo — documentar em vez de bloquear
- **Reversivel:** sim

## D76 — Workflow YAML estrutura: 1 job com 4 versoes em paralelo
- **Opcoes:**
  - (a) 4 jobs separados (`test-pg-13`, `test-pg-14`, etc.) — duplicacao
  - (b) 1 job com `strategy.matrix` (DRY)
- **Escolha:** (b)
- **Steps por job:** checkout → setup-node v4 → npm ci → typecheck → lint → build → test:unit → test:integration (PG_VERSION da matrix)
- **`fail-fast: false`** — ve todas as falhas em vez de cancelar primeira
- **Reversivel:** sim

## D77 — `setup-node@v4` com `cache: 'npm'`; Docker images via `docker pull` step
- **Justificativa:** caching de node_modules reduz cold-start ~30s; pre-pull de Docker image evita download lento em integration test (Testcontainers usa a image local)
- **Trade-off:** primeira run = full pull (~2-3min); subsequentes = <30s
- **Reversivel:** sim

---

## Alternativas descartadas

| Alternativa | Por que descartada |
|---|---|
| Script bash local rodando 4 versoes sequencial | Nao escala em CI; tempo ~30min total vs <10min em paralelo |
| Postgres 12 ou anterior | Roadmap pede 13-16; 12 EOL em 2024-11 |
| Postgres 17 | Saiu em 2024-09; aceitavel adicionar v1.x, fora de F04 escopo |
| `nodemon` ou `tsx watch` em CI | Nao faz sentido — testes sao one-shot |
| Performance bench em CI | Out-of-scope F04; v1.x |

## Decisoes deferidas (v1.x)

- PG 17 na matrix (saiu em 2024-09)
- Bench script em CI (lento, separar em workflow `bench.yml` opcional)
- Testes contra Postgres Aurora / RDS (cloud-specific, fora de dev/local)
- Custom enum types via roadmap explicit (SHOULD agora; pode virar MUST em v1.x)
- Geometric types (`point`, `polygon`) — uso raro
- `pg_lsn`, `tsvector`, `tsquery` — full-text search; v2

## Riscos abertos

- **`numeric` retorno como string** — pg driver default; documentar no README para usuario nao se surpreender. Pode-se override via `pg.types.setTypeParser(1700, parseFloat)` mas perde precisao em valores grandes — deixar default
- **`timestamptz` parsing depende de TZ do container** — Postgres default UTC; verificar via `SHOW timezone` no setup. Pinning para UTC via env `TZ=UTC` no container
- **PG 13 nao tem `pg_stat_io`** — nao usado pelo projeto, OK
- **`jsonb` key ordering** — Postgres reordena keys em armazenamento; deep equal deve ignorar ordem (`expect(obj).toEqual(...)` ignora ordem em JS objects)
