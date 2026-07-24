# Execution Summary — Plan 01 (type round-trip)

**Wave:** W1 (paralelo com P02)
**Executado em:** 2026-05-30
**Status:** ✅ done
**Tempo da suite:** 2.53s (isolada) / 40s (integration completa)

## Task completada
- **T01-1** `tests/integration/types/round-trip.test.ts` (1 file, 19 tests)

## Arquivos criados
- `tests/integration/types/round-trip.test.ts` (349 linhas)

## Testes — 19 passing
**Loop principal (17 round-trips via it.each):** uuid, text, varchar(50), integer, bigint, numeric(10,2), boolean, date, timestamp, timestamptz, json, jsonb, text[], integer[], bytea, interval, color (enum) — todos verde em PG 16.

**describe_table cross-check** (1 test apos os 17) — confirma `columns[X].type` matchea expectativa para cada um dos 17 tipos.

**bigint MAX_SAFE_INTEGER regression** (1 test extra) — prova warning de `setTypeParser(20)` ainda emitido em stderr, valor retornado como Number perdendo 1 bit de precisao. Visto no log de integration:
```
{"raw":"9007199254740993","parsed":9007199254740992,"timestamp":"...","level":"warn","msg":"int8 value exceeds Number.MAX_SAFE_INTEGER"}
```

## Gates verificados
- [x] `npm run typecheck` exit 0
- [x] `npm run lint` exit 0
- [x] `PG_VERSION=16 npx vitest run round-trip.test.ts` — 19/19 passing, 2.53s
- [x] Tempo < 30s

## Stop conditions
- Stop #1 (tipo MUST nao round-trip em PG 16): nao disparada ✅
- Stop #2 (tipo MUST falha PG antigo, OK PG 16): nao verificado (P01 testado so em PG 16; CI matrix de P02 cobrira PG 13/14/15)
- Stop #6 (jsonb deep equal falha por ordem): nao disparada (test passou com `toEqual` deep equal padrao) ✅

## Decisoes aplicadas
- D74 (it.each parametrizado): ✅
- D75 (skipIf por versao): preparado mas nao acionado em PG 16

## Desvios documentados
1. **Comparator de `interval` ajustado para `expect.objectContaining({...})`** em vez de `toEqual`. O driver `pg` retorna `PostgresInterval` apenas com campos nao-zero preenchidos (sem `minutes:0`, `seconds:0`, `milliseconds:0`). Adaptacao semanticamente correta — verifica que o objeto contem `{ days, hours }` esperados.

## Notas para outros epics
- E07-P02 (CI workflow) usara matrix `PG_VERSION` env — esse test consome `process.env.PG_VERSION ?? '16'`, entao matrix funcionara
- Tests vao rodar 4x no CI (1 por versao). Se algum SHOULD type falhar em PG antigo, adicionar `skipPgVersions` apropriado
