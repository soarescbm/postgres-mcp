import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { Pool } from 'pg';
import { startPg, type PgHandle } from '../helpers/postgres.js';

// ─── helpers ────────────────────────────────────────────────────────────────

async function waitFor(
  predicate: () => boolean,
  timeoutMs: number,
  errorContext: string,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error(`timeout esperando: ${errorContext}`)),
      timeoutMs,
    );
    const tick = (): void => {
      if (predicate()) {
        clearTimeout(timeout);
        resolve();
      } else {
        setTimeout(tick, 50);
      }
    };
    tick();
  });
}

// ─── estado compartilhado pelo suite ────────────────────────────────────────

let pg: PgHandle | undefined;
let child: ChildProcessWithoutNullStreams | undefined;
const stdoutChunks: string[] = [];
const stderrChunks: string[] = [];

// ─── helper mcpCall ─────────────────────────────────────────────────────────

async function mcpCall(
  method: string,
  params: object | undefined,
  id: number,
): Promise<Record<string, unknown>> {
  if (!child) throw new Error('server nao iniciado');
  const msg = JSON.stringify({ jsonrpc: '2.0', method, params, id });
  child.stdin.write(msg + '\n');
  await waitFor(
    () => stdoutChunks.join('').includes(`"id":${id}`),
    8000,
    `response para id ${id}`,
  ).catch((err: unknown) => {
    const stderr = stderrChunks.join('').slice(-2000);
    throw new Error(
      `${(err as Error).message}\n--- stderr (ultimas 2000 chars) ---\n${stderr}`,
    );
  });
  const lines = stdoutChunks
    .join('')
    .split('\n')
    .filter((l) => l.trim().length > 0);
  const response = lines
    .map((l) => JSON.parse(l) as Record<string, unknown>)
    .find((p) => p['id'] === id);
  if (!response) throw new Error(`Nenhuma resposta para id ${id}`);
  if (response['error']) {
    const err = response['error'] as { code: number; message: string };
    throw new Error(`MCP error ${err.code}: ${err.message}`);
  }
  return response;
}

// ─── setup / teardown ───────────────────────────────────────────────────────

beforeAll(async () => {
  // 1. Subir Postgres 16 via Testcontainer
  pg = await startPg('16');

  // 2. Build do servidor (artefato dist/ deve existir)
  await new Promise<void>((resolve, reject) => {
    const build = spawn('npm', ['run', 'build'], { stdio: 'inherit' });
    build.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`npm run build terminou com codigo ${code ?? 'null'}`));
    });
  });

  // 3. Aplicar seed.sql — executar statement por statement para garantir
  //    compatibilidade com o driver pg (multi-statement retorna apenas o 1o result)
  const seedPath = new URL('../../scripts/seed.sql', import.meta.url).pathname;
  const seedSql = readFileSync(seedPath, 'utf8');
  const pool = new Pool({ connectionString: pg.url });
  try {
    // Tenta executar como bloco unico primeiro
    await pool.query(seedSql);
  } catch {
    // Fallback: dividir por linha vazia apos ';' e executar statement a statement
    const statements = seedSql
      .split(/;\s*\n/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && !s.startsWith('--'));
    for (const stmt of statements) {
      await pool.query(stmt);
    }
  } finally {
    await pool.end();
  }

  // 4. Setar DATABASE_URL no processo corrente (para subprocesso herdar)
  process.env['DATABASE_URL'] = pg.url;

  // 5. Spawn do servidor — uma unica instancia para todo o suite (D84)
  const spawned = spawn('node', ['dist/index.js'], {
    env: {
      ...process.env,
      DATABASE_URL: pg.url,
      STATEMENT_TIMEOUT_MS: '5000',
      LOG_LEVEL: 'info',
    },
  });
  child = spawned;
  spawned.stdout.on('data', (c: Buffer) => stdoutChunks.push(c.toString()));
  spawned.stderr.on('data', (c: Buffer) => stderrChunks.push(c.toString()));

  // Aguarda confirmacao de startup no stderr
  await waitFor(
    () => stderrChunks.join('').includes('"msg":"server started"'),
    10000,
    'server started',
  );
}, 120000);

afterAll(async () => {
  if (child) {
    child.kill('SIGINT');
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error('server nao encerrou dentro de 5s')),
        5000,
      );
      child!.on('exit', () => {
        clearTimeout(timeout);
        resolve();
      });
    });
  }
  if (pg) await pg.stop();
}, 30000);

// ─── suite ──────────────────────────────────────────────────────────────────

describe('e2e smoke — 14 tools via spawn JSON-RPC', () => {
  it(
    'exercita 14 tools em 10 chamadas JSON-RPC sequenciais',
    async () => {
      // ── 1. tools/list ───────────────────────────────────────────────────
      const r1 = await mcpCall('tools/list', undefined, 1);
      const toolList = r1['result'] as { tools: Array<{ name: string }> };
      expect(toolList.tools).toHaveLength(14);
      // Verificar ordem alfabetica
      const names = toolList.tools.map((t) => t.name);
      expect([...names].sort()).toEqual(names);

      // ── 2. list_schemas ─────────────────────────────────────────────────
      const r2 = await mcpCall(
        'tools/call',
        { name: 'list_schemas', arguments: {} },
        2,
      );
      const schemasContent = r2['result'] as {
        content: Array<{ text: string }>;
      };
      const schemas = JSON.parse(schemasContent.content[0]!.text) as Array<{
        name: string;
      }>;
      expect(schemas.map((s) => s.name)).toEqual(
        expect.arrayContaining(['public', 'analytics']),
      );

      // ── 3. describe_table users ─────────────────────────────────────────
      const r3 = await mcpCall(
        'tools/call',
        { name: 'describe_table', arguments: { table: 'users' } },
        3,
      );
      const usersContent = r3['result'] as { content: Array<{ text: string }> };
      const usersSchema = JSON.parse(usersContent.content[0]!.text) as {
        columns: Array<{ name: string }>;
      };
      expect(usersSchema.columns.map((c) => c.name)).toEqual(
        expect.arrayContaining(['id', 'email', 'name']),
      );

      // ── 4. run_select COUNT users ────────────────────────────────────────
      const r4 = await mcpCall(
        'tools/call',
        {
          name: 'run_select',
          arguments: { sql: 'SELECT count(*)::int AS n FROM users' },
        },
        4,
      );
      const selectContent = r4['result'] as { content: Array<{ text: string }> };
      const countResult = JSON.parse(selectContent.content[0]!.text) as {
        rows: Array<{ n: number }>;
      };
      expect(countResult.rows[0]!.n).toBe(5);

      // ── 5. insert_row preview (confirm:false — NAO muta) ─────────────────
      const r5 = await mcpCall(
        'tools/call',
        {
          name: 'insert_row',
          arguments: {
            table: 'users',
            values: { email: 'smoke@e.com', name: 'Smoke' },
            confirm: false,
          },
        },
        5,
      );
      const previewContent = r5['result'] as { content: Array<{ text: string }> };
      const preview = JSON.parse(previewContent.content[0]!.text) as {
        mode: string;
      };
      expect(preview.mode).toBe('preview');

      // Verificar que COUNT ainda e 5 (preview nao mutou)
      const r5check = await mcpCall(
        'tools/call',
        {
          name: 'run_select',
          arguments: { sql: 'SELECT count(*)::int AS n FROM users' },
        },
        51,
      );
      const check5Content = r5check['result'] as {
        content: Array<{ text: string }>;
      };
      const check5 = JSON.parse(check5Content.content[0]!.text) as {
        rows: Array<{ n: number }>;
      };
      expect(check5.rows[0]!.n).toBe(5);

      // ── 6. insert_row execute (confirm:true — muta) ──────────────────────
      const r6 = await mcpCall(
        'tools/call',
        {
          name: 'insert_row',
          arguments: {
            table: 'users',
            values: { email: 'smoke@e.com', name: 'Smoke' },
            confirm: true,
            returning: ['id', 'email'],
          },
        },
        6,
      );
      const insertedContent = r6['result'] as { content: Array<{ text: string }> };
      const inserted = JSON.parse(insertedContent.content[0]!.text) as {
        mode: string;
        affectedRows: number;
      };
      expect(inserted.mode).toBe('executed');
      expect(inserted.affectedRows).toBe(1);

      // ── 7. update_rows (confirm:true) ────────────────────────────────────
      const r7 = await mcpCall(
        'tools/call',
        {
          name: 'update_rows',
          arguments: {
            table: 'users',
            set: { role: 'admin' },
            where: { email: 'smoke@e.com' },
            confirm: true,
          },
        },
        7,
      );
      const updatedContent = r7['result'] as { content: Array<{ text: string }> };
      const updated = JSON.parse(updatedContent.content[0]!.text) as {
        affectedRows: number;
      };
      expect(updated.affectedRows).toBe(1);

      // ── 8. delete_rows (confirm:true) ────────────────────────────────────
      const r8 = await mcpCall(
        'tools/call',
        {
          name: 'delete_rows',
          arguments: {
            table: 'users',
            where: { email: 'smoke@e.com' },
            confirm: true,
          },
        },
        8,
      );
      const deletedContent = r8['result'] as { content: Array<{ text: string }> };
      const deleted = JSON.parse(deletedContent.content[0]!.text) as {
        affectedRows: number;
      };
      expect(deleted.affectedRows).toBe(1);

      // ── 9. create_table smoke_t (confirm:true) ───────────────────────────
      const r9 = await mcpCall(
        'tools/call',
        {
          name: 'create_table',
          arguments: {
            name: 'smoke_t',
            columns: [
              { name: 'id', type: 'serial', primary_key: true },
              { name: 'value', type: 'text' },
            ],
            confirm: true,
          },
        },
        9,
      );
      const createdContent = r9['result'] as { content: Array<{ text: string }> };
      const created = JSON.parse(createdContent.content[0]!.text) as {
        mode: string;
      };
      expect(created.mode).toBe('executed');

      // ── 10. drop_table smoke_t (confirm:true) ────────────────────────────
      const r10 = await mcpCall(
        'tools/call',
        {
          name: 'drop_table',
          arguments: { table: 'smoke_t', confirm: true },
        },
        10,
      );
      const droppedContent = r10['result'] as { content: Array<{ text: string }> };
      const dropped = JSON.parse(droppedContent.content[0]!.text) as {
        mode: string;
      };
      expect(dropped.mode).toBe('executed');
    },
    30000,
  );
});
