# Execution Summary — Plan 02 (CI workflow)

**Wave:** W1 (paralelo com P01)
**Executado em:** 2026-05-30
**Status:** ✅ done

## Task completada
- **T02-1** `.github/workflows/ci.yml` (1 file, 60 linhas)

## Arquivos criados
- `.github/workflows/ci.yml`

## Estrutura
- Trigger: push + pull_request em branches `main`/`master`/`develop`
- Job: `test` rodando `ubuntu-latest`
- Strategy matrix: `pg_version: ['13', '14', '15', '16']` com `fail-fast: false`
- Steps:
  1. `actions/checkout@v4`
  2. `actions/setup-node@v4` com `node-version: '22'` + `cache: 'npm'`
  3. `npm ci`
  4. `docker pull postgres:${{ matrix.pg_version }}-alpine` (pre-pull para cache de Docker)
  5. `npm run typecheck`
  6. `npm run lint`
  7. `npm run build`
  8. `npm run test:unit -- --run`
  9. `npm run test:integration -- --run` com env `PG_VERSION: ${{ matrix.pg_version }}`

## Decisoes durante execucao
- **Tag Docker:** `tests/helpers/postgres.ts` usa `postgres:${version}-alpine` — workflow usa mesma tag (`postgres:${{matrix}}-alpine`) para reaproveitar cache de imagem.
- **`startPg` nao le `PG_VERSION` env por default** — `startPg(version: PgVersion = '16')`. Comentario documenta limitacao no topo do YAML; tests parametrizados (como `round-trip.test.ts` de P01) consomem `process.env.PG_VERSION ?? '16'` e aproveitarao a matrix. Tests com hard-coded `'16'` rodam em PG 16 independente da matrix.
- **`actionlint` nao disponivel** via npm — validacao visual + grep dos elementos criticos.

## Gates verificados
- [x] Arquivo criado, 60 linhas
- [x] Sintaxe YAML correta (visual + grep)
- [x] Matrix `[13, 14, 15, 16]` configurado
- [x] `fail-fast: false`
- [x] `cache: 'npm'` em setup-node
- [x] `.gitignore` nao exclui `.github/`

## Desvios documentados
1. **Linhas 60 vs ~30-40 esperado** — incluido bloco de comentarios explicativos no topo justificando limitacao de `startPg` + nota sobre repo nao ser git.
2. **`test:integration` script ja tem `--no-file-parallelism` embutido** (`package.json` linha 27). Workflow passa `-- --run` adicional — redundante com `vitest run` ja embutido, inofensivo (vitest ignora flag duplicada). Mantido para explicitar no workflow.

## Stop conditions
- Stop #3 (matrix > 10min): nao verificavel ate primeiro push real
- Stop #4 (actions versionadas erradas): `checkout@v4` e `setup-node@v4` sao current LTS — OK

## Notas
- Repo nao e git ainda — workflow fica armado. Sem `git init` + push, nao roda.
- Primeira run em GitHub: ~5-6min por job (cold cache); subsequentes: ~2-3min com cache. 4 jobs paralelos => wall-clock <10min.
- Apos primeiro push, considerar branch protection requerendo CI passing (out-of-scope F04).
