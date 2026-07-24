import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
  McpError,
  ErrorCode,
} from '@modelcontextprotocol/sdk/types.js';
import { ZodError } from 'zod';
import { tools } from './tools/index.js';
import { closePool } from './db/pool.js';
import { log } from './log.js';

function formatZodIssues(err: ZodError): string {
  return err.issues
    .map((i) => `${i.path.length > 0 ? i.path.join('.') : '<root>'}: ${i.message}`)
    .join('; ');
}

function readVersion(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  // Works for both `dist/server.js` and `src/server.ts` (when run via tsx) — `..` lands on the repo root.
  const pkgPath = join(here, '..', 'package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { version: string };
  return pkg.version;
}

export type ServerHandle = {
  start: () => Promise<void>;
  stop: () => Promise<void>;
};

export function createServer(): ServerHandle {
  const version = readVersion();
  const server = new Server(
    { name: 'postgres-mcp', version },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, () =>
    Promise.resolve({
      tools: tools.map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
      })),
    }),
  );

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const requestId = randomUUID();
    const reqLog = log.child({ requestId, tool: request.params.name });
    const start = Date.now();
    reqLog.info('tool call start');

    const tool = tools.find((t) => t.name === request.params.name);
    if (!tool) {
      reqLog.error('tool call failed', { reason: 'not_found' });
      throw new McpError(ErrorCode.MethodNotFound, `Tool not found: ${request.params.name}`);
    }
    try {
      const result = await tool.handler(request.params.arguments);
      reqLog.info('tool call complete', { durationMs: Date.now() - start });
      return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
    } catch (err) {
      if (err instanceof McpError) {
        reqLog.error('tool call failed', { durationMs: Date.now() - start, mcpCode: err.code });
        throw err;
      }
      if (err instanceof ZodError) {
        reqLog.error('tool call failed', { durationMs: Date.now() - start, reason: 'invalid_input' });
        throw new McpError(
          ErrorCode.InvalidParams,
          `Invalid input for ${request.params.name}: ${formatZodIssues(err)}`,
          { code: 'INVALID_INPUT' },
        );
      }
      const message = err instanceof Error ? err.message : String(err);
      reqLog.error('tool execution failed', { err });
      throw new McpError(ErrorCode.InternalError, message);
    }
  });

  return {
    async start() {
      const transport = new StdioServerTransport();
      await server.connect(transport);
      log.info('server started', { pid: process.pid, version });
    },
    async stop() {
      await server.close();
      await closePool();
      log.info('server stopped');
    },
  };
}
