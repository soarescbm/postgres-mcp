# F03 — DDL com dry-run

**Duracao alvo:** 1 semana
**Foco:** ferramentas de DDL (CREATE/ALTER/DROP) reutilizando o framework de dry-run

## Objetivos
- 5 tools DDL implementadas: create_table, alter_table, drop_table, create_index, drop_index
- Preview de cada DDL mostra SQL + dependencias afetadas (especialmente drops)

## Epics
- **E06** DDL Tools (FT16-FT20)

## Entry criteria
- F02 completa (framework `confirm` e helpers de preview prontos)

## Exit criteria
- 5 tools registradas, ambos modos testados
- `drop_table` mostra cascade no preview com lista de FKs afetadas

## Rastreabilidade PRD
- MUST: tools DDL com dry-run
- US-04, US-06
- R-01
