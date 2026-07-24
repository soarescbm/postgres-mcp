# FT11 — Contrato `confirm: boolean`

**Phase:** F02 | **Epic:** E04 | **Status:** pending | **Estimate:** M (5h)

## Objetivo
Criar abstracao reutilizavel que toda tool de mutacao adota. Sem `confirm: true` -> retorna preview, nunca executa. Com `confirm: true` -> executa e retorna resultado.

## API proposta
```ts
type DryRunResult<T> =
  | { mode: 'preview', sql: string, estimatedRows: number, plan?: object, warnings: string[] }
  | { mode: 'executed', sql: string, affectedRows: number, durationMs: number, result?: T }

withDryRun<T>(args: {
  confirm: boolean,
  build: () => { sql: string, params: unknown[] },
  preview?: () => Promise<{ estimatedRows: number, plan?: object, warnings: string[] }>,
  execute?: (sql: string, params: unknown[]) => Promise<T>
}): Promise<DryRunResult<T>>
```

## Criterios de Aceite
- [ ] Sem `confirm` ou `confirm=false` -> chama `preview` (se fornecido), retorna `mode: 'preview'`
- [ ] Com `confirm=true` -> executa via `query` em transacao (BEGIN; ...; COMMIT) e retorna `mode: 'executed'`
- [ ] Rollback automatico em erro
- [ ] Warnings (ex.: "essa operacao remove cascateando N FKs") sao computadas no preview
- [ ] Testes unit cobrem ambos modos + erro + rollback

## Arquivos a criar
- `src/db/dry-run.ts`
- `tests/unit/db/dry-run.test.ts`

## Dependencias
- FT03

## Rastreabilidade
- PRD: MUST contrato `confirm`; R-01
