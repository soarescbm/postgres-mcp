# Plan 02 — CI workflow GitHub Actions com matrix Postgres 13/14/15/16

**Wave:** W1 (paralelo com P01)
**Feature(s) cobertas:** FT21 (Matriz Postgres)
**Spec sections:** §2 entregavel 1; §3 Workflow CI structure; §5 CI gates; §6 stops 3/4
**Decisoes aplicadas:** D73 (GitHub Actions matrix), D76 (1 job + matrix paralela, fail-fast:false), D77 (setup-node@v4 cache + Docker pre-pull)
**Dependencias:** scripts npm ja definidos em `package.json` (typecheck, lint, build, test:unit, test:integration); `tests/helpers/postgres.ts` aceita `PG_VERSION` env

## Required Context
- `.planning/phases/F04-E07-test-matrix/spec.md` — §3 workflow structure, §5 CI gates
- `.planning/phases/F04-E07-test-matrix/decisions.md` — D73, D76, D77
- `package.json` scripts (verificar `test:unit`, `test:integration`, `typecheck`, `lint`, `build`)
- `tests/helpers/postgres.ts` (`startPg(version)` deve aceitar env PG_VERSION ou parametro)

---

## T02-1 — `.github/workflows/ci.yml`

**Files (1):** `.github/workflows/ci.yml` (new)

**Actions (6):**

1. **Estrutura base:**
   ```yaml
   name: CI

   on:
     push:
       branches: [main, master, develop]
     pull_request:
       branches: [main, master, develop]

   jobs:
     test:
       name: Test (PG ${{ matrix.pg_version }})
       runs-on: ubuntu-latest
       strategy:
         fail-fast: false
         matrix:
           pg_version: ['13', '14', '15', '16']
       steps:
         - uses: actions/checkout@v4
         - uses: actions/setup-node@v4
           with:
             node-version: '22'
             cache: 'npm'
         - name: Install dependencies
           run: npm ci
         - name: Pre-pull Postgres image
           run: docker pull postgres:${{ matrix.pg_version }}-alpine
         - name: Typecheck
           run: npm run typecheck
         - name: Lint
           run: npm run lint
         - name: Build
           run: npm run build
         - name: Unit tests
           run: npm run test:unit -- --run
         - name: Integration tests
           env:
             PG_VERSION: ${{ matrix.pg_version }}
           run: npm run test:integration -- --run
   ```

2. **Verificar/ajustar `tests/helpers/postgres.ts`** — deve usar `process.env.PG_VERSION` quando parametro omitido. Verificar:
   ```bash
   grep "PG_VERSION\|process.env" tests/helpers/postgres.ts
   ```
   Se `startPg()` (sem arg) ja le `PG_VERSION` env, OK. Se nao, ajustar para fallback `'16'`.

3. **`postgres:${PG_VERSION}-alpine` vs `postgres:${PG_VERSION}`:**
   - Alpine: ~80MB, mais rapido. Mas Testcontainers default usa `postgres:N` sem -alpine. Verificar qual e o default em `tests/helpers/postgres.ts`.
   - **Decisao:** o pre-pull e otimizacao; usar exato a mesma tag que `startPg` faz `new PostgreSqlContainer('postgres:N')`. Se for sem alpine, manter sem alpine no workflow.
   - Action concreta: ler `startPg` e copiar tag exata.

4. **Job summary opcional:** apos integration tests, adicionar step que escreve `$GITHUB_STEP_SUMMARY` com count de tests passing. (Opcional, melhora visibility em PR.)
   ```yaml
   - name: Job summary
     if: always()
     run: |
       echo "## PG ${{ matrix.pg_version }}" >> $GITHUB_STEP_SUMMARY
       echo "- typecheck: ${{ steps.typecheck.outcome }}" >> $GITHUB_STEP_SUMMARY
       # ... etc
   ```
   **Decisao:** skip em v1 — keep it lean.

5. **Validar localmente com `actionlint`** (opcional mas recomendado):
   ```bash
   # Instalar actionlint (Homebrew: brew install actionlint)
   actionlint .github/workflows/ci.yml
   # OU usar npx
   npx -y @rhysd/actionlint .github/workflows/ci.yml
   ```
   Verifica sintaxe YAML + Action references + expression syntax. Se houver, adicionar step ao README "Como verificar workflow antes de push".

6. **README placeholder em `F04-E09`** mencionara que o workflow rodara apos `git init` + push. Documentar em comentario do YAML:
   ```yaml
   # CI runs on push/PR to main/master/develop.
   # Repo must be a git repository pushed to GitHub for workflow to trigger.
   # As of project init, repo is not yet git — this file is armed for first push.
   ```

**Acceptance:**
- [ ] `.github/workflows/ci.yml` valido YAML
- [ ] Matrix `[13, 14, 15, 16]` configurado com `fail-fast: false`
- [ ] Cada job inclui typecheck + lint + build + test:unit + test:integration
- [ ] `cache: 'npm'` em setup-node
- [ ] `docker pull postgres:N` step antes do integration test
- [ ] Imagem Docker (tag) matchea o que `startPg` usa (alpine vs nao-alpine)
- [ ] (Opcional) Verificado com `actionlint` sem erros

---

## Stop conditions herdadas (spec §6)
- **Stop #3** (matrix > 10min): caching falhou. Verificar cache hit rate em primeira run; ajustar se nao cachear
- **Stop #4** (`actions/checkout@v4` ou `setup-node@v4` quebrado): pinning incorreto. Verificar versoes mais recentes em https://github.com/actions/checkout/releases

## Notas
- Repo nao e git ainda — `ci.yml` fica armado. Sem `git init` + push, nao roda. Aceitavel.
- Tempo esperado em primeira run: ~5-6min por job (download Docker image inclusive). Em runs subsequentes com cache: ~2-3min. 4 jobs paralelos = wall-clock total <10min.
- `fail-fast: false` e critico — sem ele, falha em PG 13 cancelaria os outros 3 jobs antes de termos info de incompatibilidade.
- Verificar se ja existe `.github/` no projeto antes de criar — esperado: nao existe (greenfield).
- Apos push, ativar GitHub branch protection requerendo CI passing antes de merge — fora de F04 escopo, documentar em README.
