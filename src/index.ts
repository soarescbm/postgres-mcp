#!/usr/bin/env node
import { createServer } from './server.js';
import { loadEnv } from './env.js';
import { log } from './log.js';

async function main(): Promise<void> {
  try {
    loadEnv();
  } catch (err) {
    log.error('env error', { err });
    process.exit(1);
  }

  const server = createServer();
  await server.start();

  let shuttingDown = false;
  function shutdown(signal: string): void {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info('shutdown initiated', { signal });

    const force = setTimeout(() => {
      log.error('shutdown timeout exceeded, forcing exit');
      process.exit(1);
    }, 5000);
    force.unref();

    void (async () => {
      try {
        await server.stop();
        clearTimeout(force);
        process.exit(0);
      } catch (err) {
        clearTimeout(force);
        log.error('shutdown error', { err });
        process.exit(1);
      }
    })();
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err: unknown) => {
  log.error('fatal error', { err });
  process.exit(1);
});
