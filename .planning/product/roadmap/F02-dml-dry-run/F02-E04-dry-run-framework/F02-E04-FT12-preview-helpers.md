# FT12 — Preview helpers

**Phase:** F02 | **Epic:** E04 | **Status:** pending | **Estimate:** S (3h)

## Objetivo
Helpers que tools de mutacao usam para calcular preview: `EXPLAIN` plan, estimativa de `rowCount` afetado, listagem de dependencias para drops.

## API
```ts
previewPlan(sql: string, params: unknown[]): Promise<object>  // EXPLAIN (FORMAT JSON)
estimateAffected(table: string, where: string, params: unknown[]): Promise<number>  // SELECT COUNT(*) FROM t WHERE ...
listAffectedDependencies(schema: string, table: string): Promise<{ table: string, fk: string }[]>  // FKs apontando para essa tabela
```

## Criterios de Aceite
- [ ] `previewPlan` wrappa o SQL em `EXPLAIN (FORMAT JSON)` e retorna objeto JSON
- [ ] `estimateAffected` roda em transacao read-only que `ROLLBACK` ao fim (nunca polui o DB)
- [ ] `listAffectedDependencies` consulta `information_schema.referential_constraints`
- [ ] Testes integration: UPDATE/DELETE em tabela com 100 rows -> preview retorna count correto

## Arquivos a criar
- `src/db/preview.ts`
- `tests/integration/db/preview.test.ts`

## Dependencias
- FT03, FT11

## Rastreabilidade
- PRD: MUST contrato `confirm` (preview obrigatorio); R-01
