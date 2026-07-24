# spec.md — F04-E07 Test Matrix

**Phase slug:** `F04-E07-test-matrix`
**Foco:** validar que o servidor funciona em **multiplas versoes do Postgres** (13/14/15/16) e que **tipos comuns** serializam corretamente atraves do servidor MCP via INSERT + SELECT round-trip
**Features cobertas:** FT21 (CI multi-versao), FT22 (Type coverage)
**Entrada:** F01+F02+F03 verificados (14 tools, 375 tests verde, framework + DML + DDL hardened)
**Saida esperada:** `.github/workflows/ci.yml` rodando matrix de 4 versoes (13/14/15/16) + suite `tests/integration/types/round-trip.test.ts` cobrindo 14 tipos Postgres comuns

---

## 1. Persona

Engenheiro DevOps + DBA Postgres com proficiencia em:
- GitHub Actions com `strategy.matrix` para builds paralelos
- Testcontainers configurado para multiplas versoes via env (`PG_VERSION`)
- Tipos Postgres e seus parsers no driver `pg`: UUID, JSONB, arrays, intervals, timestamps com timezone
- Round-trip testing (`INSERT value → SELECT → assert deep equal`)
- Comportamento de tipos em versoes antigas (PG 13 nao tem `pg_stat_io`, etc.)

Skills ativas: nenhuma adicional alem do que ja esta em `.planning/context/` e CLAUDE.md.

---

## 2. Objective

Entregar **defesa contra regressao multi-versao** em 3 entregaveis verificaveis:

1. `.github/workflows/ci.yml` com `strategy.matrix.pg_version: [13, 14, 15, 16]` rodando `npm run typecheck`, `lint`, `test:unit`, `test:integration` em paralelo para cada versao. Pipeline verde nas 4 versoes em <10min totais.
2. `tests/integration/types/round-trip.test.ts` cobre **14 tipos MUST** + 3 SHOULD (uuid, text, varchar, integer, bigint, numeric, boolean, date, timestamp, timestamptz, json, jsonb, text[], int[], + enum/interval/bytea best-effort) com round-trip via `insert_row` → `run_select`. Cada tipo valida tambem o `describe_table` (`columns[X].type` matchea expected).
3. Helper `startPg` (existente em `tests/helpers/postgres.ts`) confirmado compativel com versoes 13-16 — sem mudancas necessarias se ja parametrizado.

---

## 3. Inputs

### Entidades novas
| Nome | Local | Responsabilidade |
|---|---|---|
| Workflow CI | `.github/workflows/ci.yml` (new) | GitHub Actions com `strategy.matrix.pg_version: [13,14,15,16]`; jobs: typecheck, lint, build, test:unit, test:integration; cache de `node_modules` + Docker layers |
| `TYPE_CASES` | `tests/integration/types/round-trip.test.ts` (new) | Array de casos: `{ pgType, sampleValue, expectedRoundTrip, comparator? }` — 14 MUST + 3 SHOULD |
| Helper `compareValue` | dentro do test file | Funcao de comparacao flexivel: para `numeric` compara como string `"4.80"`; para `timestamptz` normaliza para ISO; para `jsonb` compara como objeto deep equal; outros usam `toEqual` |

### Tipos cobertos (MUST — 14)
| Tipo Postgres | Sample value | Round-trip esperado | Comparator |
|---|---|---|---|
| `uuid` | `'550e8400-e29b-41d4-a716-446655440000'` | string identica | `toEqual` |
| `text` | `'hello world'` | string identica | `toEqual` |
| `varchar(50)` | `'short'` | string identica | `toEqual` |
| `integer` | `42` | `42` (number) | `toEqual` |
| `bigint` | `9007199254740990` (proximo de MAX_SAFE_INTEGER) | number convertido | `toEqual` |
| `numeric(10,2)` | `'1234.56'` (string para insert) | `'1234.56'` (string de volta) | `toEqual` |
| `boolean` | `true` | `true` | `toEqual` |
| `date` | `'2026-05-28'` | `'2026-05-28T00:00:00.000Z'` ou similar | regex/normalize |
| `timestamp` | `'2026-05-28 12:00:00'` | Date object ou ISO | comparator |
| `timestamptz` | `'2026-05-28T12:00:00Z'` | Date object com TZ | comparator |
| `json` | `{ a: 1, b: 'x' }` | objeto deep equal | `toEqual` |
| `jsonb` | `{ a: 1, nested: { b: [1,2,3] } }` | objeto deep equal | `toEqual` |
| `text[]` | `['a', 'b', 'c']` | array identico | `toEqual` |
| `int[]` | `[1, 2, 3]` | array de numbers | `toEqual` |

### Tipos cobertos (SHOULD — 3, best-effort)
| Tipo | Sample | Nota |
|---|---|---|
| `bytea` | `'\\x68656c6c6f'` (hex escape) | Postgres retorna Buffer; converter para hex para comparar |
| `interval` | `'1 day 2 hours'` | Postgres retorna objeto `{ days, hours, ... }`; comparator custom |
| Enum customizado | criar `CREATE TYPE color AS ENUM ('red','green','blue')` no setup; coluna do tipo `color` | round-trip 'red' → 'red' |

### Regras
- Cada tipo testado isoladamente — uma tabela por tipo OU uma tabela `types_t` com 1 coluna por tipo (preferir esta — menos overhead)
- Round-trip via tools MCP (`insert_row` + `run_select`), NAO via `query()` direto — prova que o serializador da tool nao quebra
- `describe_table` deve retornar `columns[X].type` matcheando expected (validacao dupla)
- Workflow CI cacheia `node_modules` (`actions/setup-node@v4` com `cache: 'npm'`) e Docker images (`docker pull postgres:${{matrix.pg_version}}` em step separado)
- CI failure em **qualquer** versao bloqueia merge

---

## 4. Output Format

### Estrutura adicionada
```
.github/
└── workflows/
    └── ci.yml                # NEW

tests/
└── integration/
    └── types/                # NEW
        └── round-trip.test.ts
```

### CI workflow structure
```yaml
name: CI
on: [push, pull_request]
jobs:
  test:
    strategy:
      fail-fast: false  # permite ver todas as falhas antes de cancelar
      matrix:
        pg_version: ['13', '14', '15', '16']
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22, cache: 'npm' }
      - run: npm ci
      - run: npm run typecheck
      - run: npm run lint
      - run: npm run build
      - run: npm run test:unit -- --run
      - run: PG_VERSION=${{ matrix.pg_version }} npm run test:integration -- --run --no-file-parallelism
```

### Convencoes
- Test file usa `it.each(TYPE_CASES)` para parametrizar; nome descritivo por caso (`round-trips %s value correctly`)
- Setup `beforeAll` cria 1 tabela `types_t` com 17 colunas + setup do enum customizado
- `afterAll` cleanup (closePool + pg.stop)
- Sem `beforeEach` — cada caso usa COL diferente, nao colide

---

## 5. Quality Criteria

### Build & lint
- [ ] `npm run typecheck` zero erros
- [ ] `npm run lint` zero warnings
- [ ] CI workflow valida via `actionlint` (opcional)

### Tests
- [ ] `tests/integration/types/round-trip.test.ts` >=17 testes (14 MUST + 3 SHOULD)
- [ ] Cada tipo MUST passa em todas as 4 versoes PG (13/14/15/16)
- [ ] Tipos SHOULD podem falhar em PG 13 (documentar e skipar com `it.skip` condicional)

### CI gates
- [ ] Workflow valido (sintaxe YAML correta)
- [ ] Matrix de 4 versoes configurado
- [ ] Cada job inclui: typecheck + lint + build + unit + integration
- [ ] Tempo total de run <10min em GitHub Actions (todos os jobs em paralelo)
- [ ] `fail-fast: false` para diagnostico de incompatibilidade

### Cobertura
- [ ] Cobertura global mantida >=78% (atual 87.7%)
- [ ] Nao regredir nos modulos ja em 100%

---

## 6. Stop Conditions (minimo 5)

1. **Tipo MUST nao round-trip em PG 16** — falha critica do serializador. Parar e investigar pg-types parser para o OID afetado.
2. **Tipo MUST falha em PG 13/14/15 mas funciona em 16** — incompatibilidade conhecida; documentar e marcar `it.skip(['13','14'])` ou ajustar.
3. **Matrix CI > 10min total** — caching falhou ou Docker images nao baixam paralelo. Investigar `docker pull` step.
4. **`actions/checkout@v4` ou `setup-node@v4` quebrado** — version pinning incorreto.
5. **`describe_table` retorna tipo diferente do declarado** — pg_catalog format_type instavel? Investigar OID mapping.
6. **`jsonb` deep equal falha por ordem de keys** — Postgres reordena keys em jsonb; usar comparator que ignora ordem.

---

## 7. Prohibitions

### Especificas a F04-E07
- ❌ Hardcoded `version: '16'` em qualquer test — sempre `PG_VERSION` ou default
- ❌ `it.skip` permanente sem comentario `// reason: incompatibilidade PG XX, ver issue #...`
- ❌ Modificar tools (`src/tools/*`) para acomodar tipos — se um tipo falha, e bug do serializador, nao da tool
- ❌ Adicionar dependencias para parsing custom (e.g., `bignumber.js`) — usar parser nativo + helper local

### Globais (heranca)
- ❌ `console.log` runtime, default exports, vazar `DATABASE_URL`

---

## 8. Definition of Done

```bash
npm ci
npm run typecheck                          # zero
npm run lint                               # zero

# Type round-trip em PG 16 (default)
PG_VERSION=16 npm run test:integration -- --run --no-file-parallelism
# inclui round-trip.test.ts com >=17 casos

# Repetir manualmente para outras versoes (CI faz isso automaticamente)
PG_VERSION=13 npm run test:integration -- --run --no-file-parallelism tests/integration/types/
PG_VERSION=14 npm run test:integration -- --run --no-file-parallelism tests/integration/types/
PG_VERSION=15 npm run test:integration -- --run --no-file-parallelism tests/integration/types/

# Validar workflow YAML (opcional)
npx actionlint .github/workflows/ci.yml
```

### Workflow CI funcional (verificavel apos push)
1. Push para branch dispara `CI` workflow
2. 4 jobs paralelos (1 por versao)
3. Cada job: typecheck → lint → build → unit → integration
4. Todos passam em <10min total
5. Falha em qualquer versao = PR bloqueado

---

## Notas

- F04-E07 nao depende de F04-E08 nem E09 — pode rodar em paralelo
- Tipos SHOULD (enum/interval/bytea) podem virar "documentado como nao suportado" se falharem em PG 13 — decisao no review
- `setup-node@v4` com `cache: 'npm'` reduz cold-start em ~30s
- Docker images PG 13-16 sao ~300MB cada; primeira run baixa todas (~2-3min); cache de imagem em segunda run reduz para <30s
- Repo nao e git ainda — `ci.yml` fica pronto pro `git init` + push futuro
