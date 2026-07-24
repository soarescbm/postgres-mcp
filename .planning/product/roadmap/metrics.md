# Metrics — postgres-mcp

> Goals do PRD Secao 2. Atualize a coluna "Status atual" conforme fases avancam.

| Goal | Metrica | Alvo v1 | Status atual |
|---|---|---|---|
| Eliminar colagem manual de schema | IA consegue responder "quais tabelas existem?" sem ajuda | 100% | _pending_ |
| Mutacoes seguras assistidas | Dry-run impede execucoes destrutivas nao confirmadas | 100% | _pending_ |
| Uso diario imediato | Smoke test ponta-a-ponta executa em <5min | <5min | _pending_ |
| Estabilidade | Crashes em 1 semana de uso | 0 | _pending_ |
| Manutenibilidade | Cobertura em `src/db/` e `src/tools/` | >=70% | _pending_ |

## NFR objetivos
| NFR | Alvo |
|---|---|
| `list_tables` p95 latency | <500ms para 200 tabelas |
| `describe_table` p95 latency | <500ms |
| `run_select` overhead | <50ms alem do tempo da query |
| Tempo de boot do servidor | <1s |
