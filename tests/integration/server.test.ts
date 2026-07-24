import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { startPg, type PgHandle } from '../helpers/postgres.js';

const EXPECTED_TOOL_NAMES = [
  'alter_table',
  'create_index',
  'create_table',
  'delete_rows',
  'describe_table',
  'drop_index',
  'drop_table',
  'insert_row',
  'list_constraints',
  'list_indexes',
  'list_schemas',
  'list_tables',
  'run_select',
  'update_rows',
];

async function waitFor(
  predicate: () => boolean,
  timeoutMs: number,
  errorContext: string,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error(`timeout: ${errorContext}`)),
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

function spawnServer(env: Record<string, string>): {
  child: ChildProcessWithoutNullStreams;
  stdoutChunks: string[];
  stderrChunks: string[];
} {
  const child = spawn('node', ['dist/index.js'], {
    env: { ...process.env, ...env },
  });
  const stdoutChunks: string[] = [];
  const stderrChunks: string[] = [];
  child.stdout.on('data', (c: Buffer) => stdoutChunks.push(c.toString()));
  child.stderr.on('data', (c: Buffer) => stderrChunks.push(c.toString()));
  return { child, stdoutChunks, stderrChunks };
}

let pg: PgHandle | undefined;

beforeAll(async () => {
  // Build once before all smoke tests
  await new Promise<void>((resolve, reject) => {
    const build = spawn('npm', ['run', 'build'], { stdio: 'inherit' });
    build.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`npm run build exited with code ${code ?? 'null'}`));
    });
  });
  // Start a real Postgres for tools/call tests
  pg = await startPg('16');
}, 90000);

afterAll(async () => {
  if (pg) await pg.stop();
});

describe('MCP server stdio smoke', () => {
  it('tools/list returns 14 tools with valid inputSchema, no stdout pollution, exits cleanly on SIGINT', async () => {
    const { child, stdoutChunks, stderrChunks } = spawnServer({
      DATABASE_URL: 'postgresql://test:test@127.0.0.1:9999/test',
      STATEMENT_TIMEOUT_MS: '5000',
      LOG_LEVEL: 'info',
    });

    await waitFor(
      () => stderrChunks.join('').includes('"msg":"server started"'),
      5000,
      'server start',
    );

    child.stdin.write('{"jsonrpc":"2.0","method":"tools/list","id":1}\n');

    await waitFor(
      () => stdoutChunks.join('').includes('"id":1'),
      3000,
      'tools/list response',
    );

    const sigintAt = Date.now();
    child.kill('SIGINT');
    const exitCode = await new Promise<number | null>((resolve) => {
      child.on('exit', (code) => resolve(code));
    });
    const elapsed = Date.now() - sigintAt;

    expect(exitCode).toBe(0);
    expect(elapsed).toBeLessThan(2000);

    // Stdout pollution test
    const lines = stdoutChunks.join('').split('\n').filter((l) => l.trim().length > 0);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      const parsed = JSON.parse(line) as { jsonrpc?: string };
      expect(parsed.jsonrpc).toBe('2.0');
    }

    // tools/list response: 14 tools
    type ToolListItem = { name: string; description: string; inputSchema: { type: string } };
    const response = lines
      .map((l) => JSON.parse(l) as { id?: number; result?: { tools: ToolListItem[] } })
      .find((p) => p.id === 1);
    expect(response).toBeDefined();
    expect(response?.result?.tools.length).toBe(14);
    const names = response!.result!.tools.map((t) => t.name).sort();
    expect(names).toEqual(EXPECTED_TOOL_NAMES);

    // Every tool has a description (>=10 chars) and inputSchema is JSON Schema object
    for (const t of response!.result!.tools) {
      expect(t.description.length).toBeGreaterThanOrEqual(10);
      expect(t.inputSchema.type).toBe('object');
    }

    // Stderr has the JSON server-started log
    expect(stderrChunks.join('')).toMatch(/"msg":"server started"/);
  }, 15000);

  it('tools/call with invalid input returns JSON-RPC error -32602 (ZodError -> InvalidParams)', async () => {
    if (!pg) throw new Error('pg handle missing');
    const { child, stdoutChunks, stderrChunks } = spawnServer({
      DATABASE_URL: pg.url,
      STATEMENT_TIMEOUT_MS: '5000',
      LOG_LEVEL: 'info',
    });

    await waitFor(
      () => stderrChunks.join('').includes('"msg":"server started"'),
      5000,
      'server start',
    );

    child.stdin.write(
      '{"jsonrpc":"2.0","method":"tools/call","params":{"name":"describe_table","arguments":{"table":123}},"id":3}\n',
    );

    await waitFor(
      () => stdoutChunks.join('').includes('"id":3'),
      5000,
      'tools/call invalid-input response',
    );

    child.kill('SIGINT');
    await new Promise<void>((resolve) => {
      child.on('exit', () => resolve());
    });

    type RpcError = {
      id?: number;
      error?: { code: number; message: string };
    };
    const lines = stdoutChunks.join('').split('\n').filter((l) => l.trim().length > 0);
    const response = lines
      .map((l) => JSON.parse(l) as RpcError)
      .find((p) => p.id === 3);
    expect(response).toBeDefined();
    expect(response?.error).toBeDefined();
    expect(response?.error?.code).toBe(-32602);
    expect(response?.error?.message).toMatch(/describe_table/);
    expect(response?.error?.message).toMatch(/table/);

    // stderr should NOT contain unhandled rejection / UnhandledPromiseRejection markers
    const stderr = stderrChunks.join('');
    expect(stderr).not.toMatch(/UnhandledPromiseRejection/);
    expect(stderr).not.toMatch(/unhandledRejection/);
  }, 20000);

  it('tools/call list_schemas returns JSON content with public schema', async () => {
    if (!pg) throw new Error('pg handle missing');
    const { child, stdoutChunks, stderrChunks } = spawnServer({
      DATABASE_URL: pg.url,
      STATEMENT_TIMEOUT_MS: '5000',
      LOG_LEVEL: 'info',
    });

    await waitFor(
      () => stderrChunks.join('').includes('"msg":"server started"'),
      5000,
      'server start',
    );

    child.stdin.write(
      '{"jsonrpc":"2.0","method":"tools/call","params":{"name":"list_schemas","arguments":{}},"id":2}\n',
    );

    await waitFor(
      () => stdoutChunks.join('').includes('"id":2'),
      5000,
      'tools/call response',
    );

    child.kill('SIGINT');
    await new Promise<void>((resolve) => {
      child.on('exit', () => resolve());
    });

    type ContentResponse = {
      id?: number;
      result?: { content: Array<{ type: string; text: string }> };
    };
    const lines = stdoutChunks.join('').split('\n').filter((l) => l.trim().length > 0);
    const response = lines
      .map((l) => JSON.parse(l) as ContentResponse)
      .find((p) => p.id === 2);
    expect(response).toBeDefined();
    expect(response?.result?.content[0]?.type).toBe('text');

    const payload = JSON.parse(response!.result!.content[0]!.text) as Array<{
      name: string;
      owner: string;
    }>;
    const names = payload.map((s) => s.name);
    expect(names).toContain('public');
    expect(names).not.toContain('pg_catalog');
  }, 20000);

  it('tools/call emits start + complete log with same requestId UUID v4', async () => {
    if (!pg) throw new Error('pg handle missing');
    const { child, stdoutChunks, stderrChunks } = spawnServer({
      DATABASE_URL: pg.url,
      STATEMENT_TIMEOUT_MS: '5000',
      LOG_LEVEL: 'info',
    });

    await waitFor(
      () => stderrChunks.join('').includes('"msg":"server started"'),
      5000,
      'server start',
    );

    child.stdin.write(
      '{"jsonrpc":"2.0","method":"tools/call","params":{"name":"list_schemas","arguments":{}},"id":99}\n',
    );

    await waitFor(
      () => stdoutChunks.join('').includes('"id":99'),
      5000,
      'tools/call response',
    );

    child.kill('SIGINT');
    await new Promise<void>((resolve) => {
      child.on('exit', () => resolve());
    });

    const stderr = stderrChunks.join('');
    const stderrLines = stderr.split('\n').filter((l) => l.trim().length > 0);

    const startLogs = stderrLines.filter((l) => l.includes('"msg":"tool call start"'));
    const completeLogs = stderrLines.filter((l) => l.includes('"msg":"tool call complete"'));

    expect(startLogs.length).toBeGreaterThanOrEqual(1);
    expect(completeLogs.length).toBeGreaterThanOrEqual(1);

    const startParsed = JSON.parse(startLogs[0]!) as {
      requestId: string;
      tool: string;
    };
    const completeParsed = JSON.parse(completeLogs[0]!) as {
      requestId: string;
      tool: string;
      durationMs: number;
    };

    // Mesmo requestId em start e complete
    expect(startParsed.requestId).toBe(completeParsed.requestId);

    // UUID v4 valido
    const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    expect(startParsed.requestId).toMatch(UUID_V4_RE);

    // tool field presente
    expect(startParsed.tool).toBe('list_schemas');
    expect(completeParsed.tool).toBe('list_schemas');

    // durationMs >= 0 em complete
    expect(completeParsed.durationMs).toBeGreaterThanOrEqual(0);
  }, 20000);
});
