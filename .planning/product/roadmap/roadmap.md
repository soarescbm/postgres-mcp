# Roadmap — postgres-mcp

> Fonte: `PRD.md` (Secao 9). Decomposicao executavel em 4 fases.

## Visao Geral

| Phase | Slug | Foco | Duracao alvo |
|---|---|---|---|
| F01 | `F01-scaffold-schema-read` | Bootstrap + tools de leitura | 1 semana |
| F02 | `F02-dml-dry-run` | DML + framework de dry-run | 1 semana |
| F03 | `F03-ddl-dry-run` | DDL com dry-run | 1 semana |
| F04 | `F04-hardening` | Testes, observability, release interno | 1 semana |

**Total:** 9 epics, 24 features, ~70 tasks, ~4 semanas.

## Sequenciamento e dependencias

```
F01 -> F02 -> F03 -> F04
       └- F03 reutiliza dry-run de F02 -┘
```

- F02 e F03 podem rodar em paralelo apos FT11 (contrato `confirm`)
- F04 depende de todas as anteriores (testa a superficie completa)

## Entregaveis por fase

| Phase | Entregavel principal |
|---|---|
| F01 | Servidor MCP funcional respondendo `list_tables` e `run_select` |
| F02 | `insert_row`/`update_rows`/`delete_rows` com dry-run testados |
| F03 | DDL completo (`create_table`/`alter_table`/`drop_table`/`create_index`/`drop_index`) |
| F04 | Smoke test ponta-a-ponta + matriz Postgres 13-16 |

## Documentos relacionados
- [traceability.md](./traceability.md) — PRD -> features
- [risks.md](./risks.md) — riscos e mitigacoes
- [metrics.md](./metrics.md) — metricas de sucesso
- [rollout.md](./rollout.md) — plano de release
- [validation.md](./validation.md) — checklist de validacao final
