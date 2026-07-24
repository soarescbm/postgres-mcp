# pitfalls.md — Armadilhas Conhecidas e Migracoes

## P-01 — stdout pollution quebra o protocolo stdio

**Problema:** O transporte stdio usa stdout como canal exclusivo do protocolo JSON-RPC. Qualquer `console.log()`, `process.stdout.write()` ou escrita acidental em stdout (inclusive de dependencias) corrompe o stream e torna o servidor inoperante para o cliente MCP.

**Sintoma:** Cliente recebe JSON invalido ou fica em loop aguardando resposta; servidor parece "morto".

**Mitigacao:**
- Toda saida de log deve ir para `process.stderr.write()` ou `console.error()`
- Adicionar regra `'no-console': 'error'` no ESLint para bloquear `console.log` acidental
- Nunca usar `console.log` nem `console.info` em nenhum caminho de codigo do servidor
- Ao inicializar o pool `pg`, verificar se ele emite eventos em stdout (nao emite por padrao, mas confirmar com dependencias futuras)

---

## P-02 — Pool nao encerra sem handlers SIGINT/SIGTERM

**Problema:** `pg.Pool` mantem conexoes abertas com o banco. Sem `pool.end()` explicito, o processo Node fica suspenso indefinidamente apos um Ctrl+C ou sinal de shutdown, causando leak de conexoes no banco.

**Sintoma:** `node dist/index.js` nao termina ao pressionar Ctrl+C; banco acumula conexoes idle.

**Mitigacao:**
```typescript
const shutdown = async () => {
  await pool.end()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
```
Registrar esses handlers **antes** de `server.connect(transport)`.

---

## P-03 — statement_timeout nao intercepta todas as operacoes

**Problema:** `statement_timeout` no Postgres interrompe statements SQL que excedem o tempo configurado, mas **nao** bloqueia operacoes de lock/espera por lock (`lock_timeout` e separado), e em algumas versoes do servidor, DDL pesado pode ignorar o timeout dependendo do estado interno.

**Sintoma:** Query de schema em banco muito grande demora mais que o esperado sem ser cancelada.

**Mitigacoes:**
- Configurar tambem `lock_timeout` separadamente se relevante: `SET lock_timeout = '5s'`
- Para F01 (tools read-only), o risco e baixo — queries de `information_schema` e `pg_catalog` em bancos com ate 200 tabelas sao rapidas
- Documentar o limite: `statement_timeout` cobre queries; nao e garantia absoluta para DDL

---

## P-04 — BigInt em pg (colunas int8/bigint)

**Problema:** O driver `pg` retorna colunas `int8` (OID 20, tipo `bigint`) como `string` por padrao (para evitar perda de precisao em valores > `Number.MAX_SAFE_INTEGER`). Ao serializar com `JSON.stringify`, esses valores chegam como strings ao cliente MCP, podendo confundir o LLM.

**Sintoma:** Coluna `id bigint` retorna `"42"` (string) em vez de `42` (number) no JSON.

**Mitigacao:**
```typescript
import { types } from 'pg'

// Converter int8 para number (seguro ate 2^53 - 1 = ~9 * 10^15):
types.setTypeParser(20, (val) => parseInt(val, 10))

// Alternativa segura para valores gigantes: manter como string e documentar.
```
Registrar `setTypeParser` **antes** de criar qualquer `Pool`.

---

## P-05 — jsonb vs json: parsing automatico inconsistente

**Problema:** O driver `pg` parseia `jsonb` (OID 3802) automaticamente para objeto JS. O tipo `json` (OID 114) tambem e parseado por padrao nas versoes modernas do `pg`, mas comportamentos podem variar em versoes mais antigas ou com type parsers customizados conflitantes.

**Sintoma:** Coluna `json` retorna string raw em vez de objeto; ou coluna `jsonb` retorna objeto quando se esperava string.

**Mitigacao:**
- Para `describe_table` / `run_select`, sempre verificar se o valor ja e objeto antes de `JSON.stringify` adicionar escaping duplo
- Se necessario, adicionar type parser explicito para garantir comportamento uniforme:
  ```typescript
  types.setTypeParser(114, (val) => JSON.parse(val))  // json
  types.setTypeParser(3802, (val) => JSON.parse(val)) // jsonb (ja e default)
  ```

---

## P-06 — information_schema lento em bancos grandes

**Problema:** `information_schema.columns`, `table_constraints` e outras views fazem joins sobre `pg_catalog` internamente, adicionando overhead. Em schemas com centenas de tabelas e milhares de colunas, queries podem ultrapassar 500ms (requisito NFR do PRD).

**Sintoma:** `describe_table` demora >500ms em banco com schema complexo.

**Mitigacao:**
- Para `list_tables` e `list_schemas`: `information_schema` e aceitavel (queries simples)
- Para `describe_table` com colunas e tipos: misturar `information_schema.columns` para nullable/default e `pg_catalog.pg_attribute` + `pg_catalog.pg_type` para tipo nativo completo
- Para `list_indexes`: usar `pg_catalog.pg_indexes` diretamente (view materializada, muito mais rapida)
- Sempre adicionar `WHERE table_schema = $1 AND table_name = $2` para evitar full scan

---

## P-07 — Comentarios SQL enganam validacao por regex

**Problema:** Um regex simples como `/^\s*SELECT/i` pode ser enganado por:
- `-- DROP TABLE users\nSELECT 1` — comentario com keyword destrutiva antes do SELECT
- `SELECT '-- DELETE FROM users'` — string literal com keyword
- `/* UPDATE */ SELECT 1` — comentario bloco antes do statement real

**Sintoma:** Validator aceita query maliciosa ou rejeita query valida.

**Mitigacoes:**
- **Abordagem 1 — regex defensivo:** strip de comentarios (`--` ate fim de linha e `/* ... */`) antes de aplicar o regex; verificar que o **primeiro token real** seja `SELECT`, `EXPLAIN` ou `WITH`
- **Abordagem 2 — AST via libpg-query:** parse real do SQL; verifica o tipo do statement sem ambiguidade; mais robusto; tem binding nativo para Node 20
- A decisao e da fase de design (FT09); documentar a escolha em `decisions.md`

---

## P-08 — EXPLAIN ANALYZE executa a query de verdade

**Problema:** `EXPLAIN ANALYZE <query>` **executa a query de fato** para coletar estatisticas reais. Se a query for um `DELETE` ou `UPDATE` passado indevidamente, os dados sao alterados.

**Sintoma:** Uso incorreto de `EXPLAIN ANALYZE` em tools de dry-run vaza mutacoes reais.

**Mitigacoes:**
- Em tools de preview (dry-run), usar apenas `EXPLAIN (FORMAT JSON) ...` (sem `ANALYZE`)
- `EXPLAIN ANALYZE` so e permitido em `run_select` com `explain: true`, onde o validator ja garante que o statement e `SELECT`
- Documentar essa distincao claramente no codigo (`src/tools/run-select.ts`)

---

## P-09 — TIMESTAMP sem timezone vs timestamptz

**Problema:** O tipo `timestamp` (sem timezone) retorna um objeto `Date` JS com o timezone local da maquina aplicado. O tipo `timestamptz` retorna um objeto `Date` com UTC correto. Essa diferenca pode causar bugs sutis ao serializar para JSON (ambos viram string ISO 8601, mas com offsets diferentes).

**Sintoma:** Coluna `created_at timestamp` mostra horario incorreto dependendo do timezone do servidor.

**Mitigacao:**
- Sempre recomendar `timestamptz` na documentacao das tools de DDL
- Em `run_select`, serializar `Date` objects para ISO string explicitamente:
  ```typescript
  // pg ja serializa Date para string no JSON, mas tornar explicito:
  rows.map(row => Object.fromEntries(
    Object.entries(row).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v])
  ))
  ```

---

## P-10 — search_path interfere em queries de pg_catalog

**Problema:** Se o `search_path` estiver configurado com schemas customizados, referencias sem qualificacao de schema como `pg_class` podem ser resolvidas para uma tabela de usuario com o mesmo nome (improvavel, mas possivel em databases manipulados maliciosamente).

**Mitigacao:**
- Sempre qualificar schema em queries de catalog: `pg_catalog.pg_class`, `pg_catalog.pg_attribute`, `pg_catalog.pg_index`
- Alternativa: adicionar `pg_catalog` ao inicio do search_path via session: `SET search_path = pg_catalog, public`

---

## P-11 — SSL em producao vs Postgres local sem SSL

**Problema:** `DATABASE_URL` com `?sslmode=require` falha em instancias Postgres locais que nao tem SSL configurado. Inversamente, conexoes a Postgres remoto sem `sslmode` podem ser interceptadas.

**Sintoma:** `Error: self signed certificate` ou `Error: SSL is not enabled on the server`.

**Mitigacao:**
- `.env.example` deve documentar o parametro `sslmode`
- Em `src/db/pool.ts`, detectar se `DATABASE_URL` ja inclui `sslmode`; nao sobrescrever
- Para dev/local (escopo de v1): `?sslmode=disable` ou omitir o parametro
- Nunca hardcodar `ssl: { rejectUnauthorized: false }` sem documentar o risco

---

## P-12 — Vazamento de DATABASE_URL em logs e mensagens de erro

**Problema:** `pg.DatabaseError` pode incluir o connection string ou partes dele em `message`. Logs JSON que serializem o objeto de erro completo podem vazar credenciais.

**Sintoma:** Mensagem de erro no cliente MCP contem `postgresql://user:password@host/db`.

**Mitigacoes:**
- Nunca logar `process.env.DATABASE_URL` completa; logar apenas host + database (parsear a URL)
- Ao converter `pg.DatabaseError` para `McpError`, usar apenas campos seguros: `err.message`, `err.code` (ex.: `23505`), `err.detail`, `err.hint` — **nunca** `err.connectionParameters`
- Em logs JSON de `error`, sanitizar qualquer string que contenha o padrao `postgresql://` ou `postgres://`

---

## P-13 — noUncheckedIndexedAccess e acesso a arrays em resultados pg

**Problema:** Com `noUncheckedIndexedAccess: true` no tsconfig (recomendado no CLAUDE.md), `result.rows[0]` tem tipo `Row | undefined`, nao `Row`. Codigo que assume que a query sempre retorna pelo menos uma linha vai falhar na compilacao.

**Sintoma:** Erro de tipo: `Object is possibly 'undefined'` ao acessar `rows[0].some_column`.

**Mitigacao:**
- Sempre fazer guard: `if (result.rows.length === 0) throw new McpError(...)`
- Ou usar optional chaining: `result.rows[0]?.name`
- Esta e uma propriedade desejavel — forca tratamento explicito de resultados vazios

---

## P-14 — Multiplos statements em run_select

**Problema:** O driver `pg` executa multiplos statements separados por `;` em uma unica chamada `pool.query()`. Se o validator aceitar `SELECT 1; DELETE FROM users`, o banco executara ambos.

**Sintoma:** Mutacao acidental via `run_select`.

**Mitigacao:**
- O validator (FT09) deve rejeitar explicitamente qualquer SQL com multiplos statements (verificar presenca de `;` fora de strings e comentarios)
- Com `libpg-query`, o parse retorna um array de statements — rejeitar se `length > 1`
- Com regex, strip strings/comentarios e verificar ausencia de `;` interno

---

## P-15 — Pool event handlers e unhandled promise rejections

**Problema:** O evento `error` do `pg.Pool` (para erros de conexao idle) deve ter handler; caso contrario, o processo crasha com `unhandledRejection`.

**Mitigacao:**
```typescript
pool.on('error', (err) => {
  process.stderr.write(JSON.stringify({ level: 'error', msg: 'pool idle error', err: err.message }) + '\n')
})
```
