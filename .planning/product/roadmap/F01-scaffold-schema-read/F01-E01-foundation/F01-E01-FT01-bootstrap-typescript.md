# FT01 — Bootstrap TypeScript + scripts

**Phase:** F01 | **Epic:** E01 | **Status:** pending | **Estimate:** S (4h)

## Objetivo
Inicializar o projeto Node/TypeScript com toolchain completo (build, test, lint, format) configurado em strict mode.

## Criterios de Aceite
- [ ] `package.json` com `type: module`, scripts: `build`, `dev`, `test`, `test:watch`, `test:coverage`, `lint`, `typecheck`
- [ ] `tsconfig.json` strict (`strict`, `noImplicitAny`, `strictNullChecks`, `noUncheckedIndexedAccess`)
- [ ] Saida de build em `dist/`
- [ ] `eslint` + `prettier` configurados; `eslint .` retorna zero
- [ ] `.editorconfig` presente
- [ ] `.gitignore` cobre `node_modules/`, `dist/`, `.env`, `*.log`, `.planning/pwdev-audit.db*`
- [ ] `npm install` instala sem erros

## Arquivos a criar
- `package.json`
- `tsconfig.json`
- `.eslintrc.json` (ou `eslint.config.js`)
- `.prettierrc`
- `.editorconfig`
- `.gitignore`
- `vitest.config.ts`

## Dependencias
- Runtime: `@modelcontextprotocol/sdk`, `pg`
- Dev: `typescript`, `vitest`, `@vitest/coverage-v8`, `tsx`, `eslint`, `@typescript-eslint/*`, `prettier`, `@types/node`, `@types/pg`

## Notas tecnicas
- Node 20+ (engines no `package.json`)
- ESM modules
- Build com `tsc` puro na v1; pode trocar para `tsup` em v1.x se quisermos shipping otimizado

## Rastreabilidade
- PRD: NFR Manutenibilidade (TS strict, lint sem warnings)
