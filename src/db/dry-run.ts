/**
 * Abstracao de dry-run para tools de mutacao (DML/DDL).
 *
 * Contrato: `confirm: false` -> chama `preview()`, retorna `mode: 'preview'` (NUNCA executa).
 *           `confirm: true`  -> chama `execute()`, retorna `mode: 'executed'`.
 */

export type DryRunResult<T> =
  | { mode: 'preview'; sql: string; estimatedRows: number; plan?: object; warnings: string[] }
  | { mode: 'executed'; sql: string; affectedRows: number; durationMs: number; result?: T };

export type DryRunArgs<T> = {
  confirm: boolean;
  build: () => { sql: string; params: ReadonlyArray<unknown> };
  preview: (built: { sql: string; params: ReadonlyArray<unknown> }) => Promise<{
    estimatedRows: number;
    plan?: object;
    warnings?: string[];
  }>;
  execute: (sql: string, params: ReadonlyArray<unknown>) => Promise<{
    result?: T;
    affectedRows: number;
  }>;
};

/**
 * Executa o contrato dry-run: preview (sem efeitos) ou execute (com efeitos),
 * dependendo do flag `confirm`.
 *
 * Invariante critica: `execute` NUNCA e chamado quando `confirm` e `false`.
 *
 * PRE-CONDICAO — `confirm` deve ser `boolean` primitivo (`true` ou `false`).
 * O dispatch usa `if (!args.confirm)`; valores truthy nao-boolean (string
 * `'true'`, numero `1`, objeto `{}`) seriam tratados como `confirm: true` e
 * cairiam no caminho `execute`. As tools MCP que consomem `withDryRun` devem
 * validar `confirm: z.boolean()` via Zod ANTES de invocar — F02-E05 segue
 * esse padrao para todas as DML tools.
 */
export async function withDryRun<T>(args: DryRunArgs<T>): Promise<DryRunResult<T>> {
  const built = args.build();

  if (!args.confirm) {
    const { estimatedRows, plan, warnings } = await args.preview(built);
    return {
      mode: 'preview',
      sql: built.sql,
      estimatedRows,
      plan,
      warnings: warnings ?? [],
    };
  }

  const start = Date.now();
  const { result, affectedRows } = await args.execute(built.sql, built.params);
  return {
    mode: 'executed',
    sql: built.sql,
    affectedRows,
    durationMs: Date.now() - start,
    result,
  };
}
