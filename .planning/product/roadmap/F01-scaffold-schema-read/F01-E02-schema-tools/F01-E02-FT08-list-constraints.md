# FT08 — list_constraints

**Phase:** F01 | **Epic:** E02 | **Status:** pending | **Estimate:** S (2h)

## Objetivo
Listar constraints de uma tabela: PRIMARY KEY, UNIQUE, FOREIGN KEY, CHECK.

## Input schema
```json
{
  "table": { "type": "string" },
  "schema": { "type": "string", "default": "public" }
}
```

## Output
```json
[
  { "name": "users_pkey", "type": "PRIMARY KEY", "columns": ["id"] },
  { "name": "users_email_check", "type": "CHECK", "definition": "email LIKE '%@%'" }
]
```

## Criterios de Aceite
- [ ] Consulta `information_schema.table_constraints` + `key_column_usage` + `check_constraints`
- [ ] Tipos cobertos: PRIMARY KEY, UNIQUE, FOREIGN KEY, CHECK
- [ ] Teste integration: todos os tipos

## Arquivos a criar
- `src/tools/list-constraints.ts`
- `tests/integration/tools/list-constraints.test.ts`

## Dependencias
- FT03

## Rastreabilidade
- PRD: MUST `list_constraints`; US-02
