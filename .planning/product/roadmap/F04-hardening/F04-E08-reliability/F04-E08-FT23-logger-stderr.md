# FT23 — Logger JSON em stderr

**Phase:** F04 | **Epic:** E08 | **Status:** pending | **Estimate:** S (3h)

## Objetivo
Logger estruturado que emite JSON em stderr. Usado por todas as tools e pelo servidor.

## API
```ts
log.info(message: string, fields?: Record<string, unknown>): void
log.warn(message: string, fields?: Record<string, unknown>): void
log.error(message: string, fields?: Record<string, unknown>): void
log.child(extra: Record<string, unknown>): Logger  // ex.: log.child({ requestId })
```

## Criterios de Aceite
- [ ] Output: `{ timestamp, level, msg, requestId?, ...fields }` em stderr
- [ ] `level` configuravel via env `LOG_LEVEL` (default `info`)
- [ ] `requestId` propagado em handlers de tool (UUID v4 por request)
- [ ] **Sanitizacao:** redaction automatico de `DATABASE_URL`, `password=`, tokens
- [ ] Test verifica que `DATABASE_URL` nao vaza nem em error path

## Arquivos a criar
- `src/log.ts`
- `tests/unit/log.test.ts`

## Dependencias
- FT01

## Rastreabilidade
- PRD: NFR observabilidade; seguranca (DATABASE_URL nunca logada)
