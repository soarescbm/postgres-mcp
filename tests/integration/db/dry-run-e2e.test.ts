/**
 * Teste E2E de prova de propriedade do framework dry-run.
 *
 * Objetivo: verificar com Postgres real que:
 *   - confirm: false NAO muta o banco (invariante critica)
 *   - confirm: true  muta o banco (comportamento esperado)
 *
 * Usa SELECT count(*) antes/depois de cada chamada como evidencia concreta.
 * Stop condition #1: se qualquer teste de confirm:false detectar mutacao, o contrato esta quebrado.
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { McpError } from '@modelcontextprotocol/sdk/types.js';
import { startPg, type PgHandle } from '../../helpers/postgres.js';
import { closePool } from '../../../src/db/pool.js';
import { query } from '../../../src/db/query.js';
import { withDryRun } from '../../../src/db/dry-run.js';

let handle: PgHandle;

beforeAll(async () => {
  handle = await startPg('16');
  process.env.DATABASE_URL = handle.url;
  process.env.STATEMENT_TIMEOUT_MS = '5000';
  process.env.POOL_MAX = '5';
}, 60_000);

beforeEach(async () => {
  // Tabela vazia idempotente antes de cada teste
  await query('DROP TABLE IF EXISTS t', []);
  await query('CREATE TABLE t (id serial PRIMARY KEY, name text)', []);
});

afterAll(async () => {
  await closePool();
  if (handle) await handle.stop();
});

/**
 * Helper: conta rows na tabela t via query direta (sem withDryRun).
 * Nao pode usar o framework — seria recursao logica invalida.
 */
async function countT(): Promise<number> {
  const r = await query<{ count: string }>('SELECT count(*)::text AS count FROM t', []);
  return Number(r.rows[0]!.count);
}

// ---------------------------------------------------------------------------
// Testes de propriedade
// ---------------------------------------------------------------------------

describe('dry-run-e2e — prova de propriedade', () => {
  it('Test #1 — INSERT dry-run NAO muta o banco (invariante critica)', async () => {
    const before = await countT();
    expect(before).toBe(0);

    const result = await withDryRun({
      confirm: false,
      build: () => ({ sql: 'INSERT INTO t(name) VALUES($1)', params: ['alice'] }),
      preview: async () => ({ estimatedRows: 1, warnings: [] }),
      execute: async (s, p) => {
        const r = await query(s, p);
        return { result: r, affectedRows: r.rowCount ?? 0 };
      },
    });

    // Verificar resultado de preview
    expect(result.mode).toBe('preview');
    if (result.mode === 'preview') {
      expect(result.estimatedRows).toBe(1);
      expect(Array.isArray(result.warnings)).toBe(true);
    }

    // PROVA CRITICA: banco nao foi mutado
    const after = await countT();
    expect(after).toBe(before); // deve continuar 0
  });

  it('Test #2 — INSERT confirm:true MUTA o banco', async () => {
    const before = await countT();
    expect(before).toBe(0);

    const result = await withDryRun({
      confirm: true,
      build: () => ({ sql: 'INSERT INTO t(name) VALUES($1)', params: ['alice'] }),
      preview: async () => ({ estimatedRows: 1, warnings: [] }),
      execute: async (s, p) => {
        const r = await query(s, p);
        return { result: r, affectedRows: r.rowCount ?? 0 };
      },
    });

    // Verificar resultado de execute
    expect(result.mode).toBe('executed');
    if (result.mode === 'executed') {
      expect(result.affectedRows).toBe(1);
      expect(typeof result.durationMs).toBe('number');
      expect(result.durationMs).toBeGreaterThanOrEqual(0);
    }

    // PROVA: banco foi mutado
    const after = await countT();
    expect(after).toBe(before + 1); // deve ser 1
  });

  it('Test #3 — DELETE dry-run NAO remove rows (invariante critica)', async () => {
    // Pre-popular 3 rows
    await query("INSERT INTO t(name) VALUES('a'),('b'),('c')", []);
    const before = await countT();
    expect(before).toBe(3);

    const result = await withDryRun({
      confirm: false,
      build: () => ({ sql: 'DELETE FROM t', params: [] }),
      preview: async () => ({ estimatedRows: 3, warnings: [] }),
      execute: async (s, p) => {
        const r = await query(s, p);
        return { result: r, affectedRows: r.rowCount ?? 0 };
      },
    });

    // Verificar resultado de preview
    expect(result.mode).toBe('preview');

    // PROVA CRITICA: banco nao foi mutado
    const after = await countT();
    expect(after).toBe(3); // deve continuar 3
  });

  it('Test #4 — DELETE confirm:true REMOVE todos os rows', async () => {
    // Pre-popular 3 rows
    await query("INSERT INTO t(name) VALUES('a'),('b'),('c')", []);
    const before = await countT();
    expect(before).toBe(3);

    const result = await withDryRun({
      confirm: true,
      build: () => ({ sql: 'DELETE FROM t', params: [] }),
      preview: async () => ({ estimatedRows: 3, warnings: [] }),
      execute: async (s, p) => {
        const r = await query(s, p);
        return { result: r, affectedRows: r.rowCount ?? 0 };
      },
    });

    // Verificar resultado de execute
    expect(result.mode).toBe('executed');
    if (result.mode === 'executed') {
      expect(result.affectedRows).toBe(3);
    }

    // PROVA: banco foi mutado (todos removidos)
    const after = await countT();
    expect(after).toBe(0);
  });

  it('Test #5 — build() e chamado exatamente uma vez', async () => {
    let buildCalls = 0;

    await withDryRun({
      confirm: true,
      build: () => {
        buildCalls++;
        return { sql: 'INSERT INTO t(name) VALUES($1)', params: ['solo'] };
      },
      preview: async () => ({ estimatedRows: 1, warnings: [] }),
      execute: async (s, p) => {
        const r = await query(s, p);
        return { result: r, affectedRows: r.rowCount ?? 0 };
      },
    });

    // Garantia de semantica: SQL nao e construido duas vezes
    expect(buildCalls).toBe(1);
  });

  it('Test #7 — erro real de DB em execute (NOT NULL violation) propaga + estado consistente', async () => {
    await query('DROP TABLE IF EXISTS t_constraint', []);
    await query('CREATE TABLE t_constraint (id serial PRIMARY KEY, name text NOT NULL)', []);
    const beforeCount = Number(
      (await query<{ c: string }>('SELECT count(*)::text AS c FROM t_constraint', [])).rows[0]!.c,
    );

    let caught: unknown;
    try {
      await withDryRun({
        confirm: true,
        build: () => ({
          sql: 'INSERT INTO t_constraint(name) VALUES($1)',
          params: [null], // viola NOT NULL → 23502
        }),
        preview: async () => ({ estimatedRows: 1, warnings: [] }),
        execute: async (sql, params) => {
          const r = await query(sql, params);
          return { result: r, affectedRows: r.rowCount ?? 0 };
        },
      });
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(McpError);
    expect((caught as McpError).data).toMatchObject({ code: 'CONSTRAINT_VIOLATION', pgCode: '23502' });

    const afterCount = Number(
      (await query<{ c: string }>('SELECT count(*)::text AS c FROM t_constraint', [])).rows[0]!.c,
    );
    expect(afterCount).toBe(beforeCount); // statement atomico

    await query('DROP TABLE t_constraint', []);
  });

  it('Test #6 — erro em execute propaga sem swallowing e estado do banco permanece consistente', async () => {
    const before = await countT();
    expect(before).toBe(0);

    let caughtError: Error | undefined;

    try {
      await withDryRun({
        confirm: true,
        build: () => ({ sql: 'INSERT INTO t(name) VALUES($1)', params: ['boom'] }),
        preview: async () => ({ estimatedRows: 1, warnings: [] }),
        execute: async () => {
          // Lanca antes de chamar query() — statement nunca chega ao DB
          throw new Error('boom');
        },
      });
    } catch (err) {
      caughtError = err instanceof Error ? err : new Error(String(err));
    }

    // Erro deve ter propagado
    expect(caughtError).toBeDefined();
    expect(caughtError!.message).toContain('boom');

    // PROVA: banco permanece consistente (nenhum INSERT chegou ao DB)
    const after = await countT();
    expect(after).toBe(before); // deve continuar 0
  });
});
