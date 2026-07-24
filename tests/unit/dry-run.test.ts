import { describe, it, expect, vi } from 'vitest';
import { withDryRun } from '../../src/db/dry-run.js';
import type { DryRunArgs } from '../../src/db/dry-run.js';

// Helpers para construir args de teste
function makeArgs<T>(
  confirm: boolean,
  overrides: Partial<DryRunArgs<T>> = {},
): DryRunArgs<T> {
  return {
    confirm,
    build: vi.fn(() => ({ sql: 'INSERT INTO t(v) VALUES($1)', params: ['x'] })),
    preview: vi.fn(async () => ({
      estimatedRows: 3,
      plan: { Plan: {} },
      warnings: ['aviso1'],
    })),
    execute: vi.fn(async () => ({
      affectedRows: 1,
      result: undefined,
    })),
    ...overrides,
  };
}

describe('withDryRun — modo preview (confirm: false)', () => {
  it('nao chama execute quando confirm e false', async () => {
    const args = makeArgs<void>(false);
    await withDryRun(args);
    expect(args.execute).not.toHaveBeenCalled();
  });

  it('chama preview quando confirm e false', async () => {
    const args = makeArgs<void>(false);
    await withDryRun(args);
    expect(args.preview).toHaveBeenCalledOnce();
  });

  it('retorna mode preview', async () => {
    const args = makeArgs<void>(false);
    const result = await withDryRun(args);
    expect(result.mode).toBe('preview');
  });

  it('resultado preview contem sql, estimatedRows, plan e warnings', async () => {
    const args = makeArgs<void>(false);
    const result = await withDryRun(args);
    if (result.mode !== 'preview') throw new Error('mode inesperado');
    expect(result.sql).toBe('INSERT INTO t(v) VALUES($1)');
    expect(result.estimatedRows).toBe(3);
    expect(result.plan).toEqual({ Plan: {} });
    expect(result.warnings).toEqual(['aviso1']);
  });

  it('warnings default para [] quando preview nao retorna warnings', async () => {
    const args = makeArgs<void>(false, {
      preview: vi.fn(async () => ({ estimatedRows: 0 })),
    });
    const result = await withDryRun(args);
    if (result.mode !== 'preview') throw new Error('mode inesperado');
    expect(result.warnings).toEqual([]);
  });

  it('plan opcional ausente nao e incluido no resultado quando nao fornecido', async () => {
    const args = makeArgs<void>(false, {
      preview: vi.fn(async () => ({ estimatedRows: 0 })),
    });
    const result = await withDryRun(args);
    if (result.mode !== 'preview') throw new Error('mode inesperado');
    expect(result.plan).toBeUndefined();
  });

  it('propaga erro lancado por preview', async () => {
    const args = makeArgs<void>(false, {
      preview: vi.fn(async () => { throw new Error('preview falhou'); }),
    });
    await expect(withDryRun(args)).rejects.toThrow('preview falhou');
  });
});

describe('withDryRun — modo executed (confirm: true)', () => {
  it('chama execute quando confirm e true', async () => {
    const args = makeArgs<void>(true);
    await withDryRun(args);
    expect(args.execute).toHaveBeenCalledOnce();
  });

  it('nao chama preview quando confirm e true', async () => {
    const args = makeArgs<void>(true);
    await withDryRun(args);
    expect(args.preview).not.toHaveBeenCalled();
  });

  it('retorna mode executed', async () => {
    const args = makeArgs<void>(true);
    const result = await withDryRun(args);
    expect(result.mode).toBe('executed');
  });

  it('resultado executed contem sql, affectedRows e durationMs >= 0', async () => {
    const args = makeArgs<void>(true);
    const result = await withDryRun(args);
    if (result.mode !== 'executed') throw new Error('mode inesperado');
    expect(result.sql).toBe('INSERT INTO t(v) VALUES($1)');
    expect(result.affectedRows).toBe(1);
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('propaga erro lancado por execute', async () => {
    const args = makeArgs<void>(true, {
      execute: vi.fn(async () => { throw new Error('execute falhou'); }),
    });
    await expect(withDryRun(args)).rejects.toThrow('execute falhou');
  });

  it('result opcional e passado adiante', async () => {
    const args = makeArgs<{ id: number }>(true, {
      execute: vi.fn(async () => ({
        affectedRows: 1,
        result: { id: 42 },
      })),
    });
    const result = await withDryRun(args);
    if (result.mode !== 'executed') throw new Error('mode inesperado');
    expect(result.result).toEqual({ id: 42 });
  });
});

describe('withDryRun — invariantes de build()', () => {
  it('chama build() exatamente uma vez em modo preview', async () => {
    const args = makeArgs<void>(false);
    await withDryRun(args);
    expect(args.build).toHaveBeenCalledOnce();
  });

  it('chama build() exatamente uma vez em modo execute', async () => {
    const args = makeArgs<void>(true);
    await withDryRun(args);
    expect(args.build).toHaveBeenCalledOnce();
  });

  it('passa o sql e params corretos de build() para execute()', async () => {
    const sql = 'DELETE FROM t WHERE id = $1';
    const params = [99];
    const args = makeArgs<void>(true, {
      build: vi.fn(() => ({ sql, params })),
    });
    await withDryRun(args);
    expect(args.execute).toHaveBeenCalledWith(sql, params);
  });
});
