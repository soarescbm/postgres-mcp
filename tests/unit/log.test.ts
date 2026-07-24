import { describe, it, expect, vi, afterEach } from 'vitest';
import { log } from '../../src/log.js';

type CaptureResult = { lines: string[]; restore: () => void };

function captureStream(stream: NodeJS.WriteStream): CaptureResult {
  const lines: string[] = [];
  const spy = vi.spyOn(stream, 'write').mockImplementation((chunk: unknown) => {
    if (typeof chunk === 'string') lines.push(chunk);
    return true;
  });
  return { lines, restore: () => spy.mockRestore() };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('log', () => {
  it('writes JSON line to stderr only (never stdout)', () => {
    const err = captureStream(process.stderr);
    const out = captureStream(process.stdout);
    log.info('hello');
    err.restore();
    out.restore();
    expect(err.lines.length).toBe(1);
    expect(out.lines.length).toBe(0);
    const parsed = JSON.parse(err.lines[0]!);
    expect(parsed.level).toBe('info');
    expect(parsed.msg).toBe('hello');
    expect(typeof parsed.timestamp).toBe('string');
  });

  it('emits valid JSON each call across all levels', () => {
    const err = captureStream(process.stderr);
    log.info('info msg');
    log.warn('warn msg', { count: 3 });
    log.error('err msg', { x: 'y' });
    err.restore();
    expect(err.lines.length).toBe(3);
    for (const line of err.lines) {
      expect(() => JSON.parse(line)).not.toThrow();
    }
  });

  it('redacts DATABASE_URL in top-level fields', () => {
    const err = captureStream(process.stderr);
    log.info('boot', { databaseUrl: 'postgresql://user:pass@host:5432/db' });
    err.restore();
    const parsed = JSON.parse(err.lines[0]!);
    expect(parsed.databaseUrl).toBe('[REDACTED]');
  });

  it('redacts DATABASE_URL in msg', () => {
    const err = captureStream(process.stderr);
    log.error('failed: postgresql://leak@h/d');
    err.restore();
    const parsed = JSON.parse(err.lines[0]!);
    expect(parsed.msg).not.toContain('postgresql://');
    expect(parsed.msg).toContain('[REDACTED]');
  });

  it('redacts DATABASE_URL in nested objects and arrays', () => {
    const err = captureStream(process.stderr);
    log.error('boom', {
      nested: { url: 'postgres://u:p@h/d' },
      list: ['postgres://x/y', 'plain'],
    });
    err.restore();
    const parsed = JSON.parse(err.lines[0]!);
    expect(parsed.nested.url).toBe('[REDACTED]');
    expect(parsed.list[0]).toBe('[REDACTED]');
    expect(parsed.list[1]).toBe('plain');
  });

  it('serializes Error fields as name + message + code (no stack)', () => {
    const err = captureStream(process.stderr);
    const e = new Error('boom') as Error & { code?: string };
    e.code = 'E_TEST';
    log.error('caught', { err: e });
    err.restore();
    const parsed = JSON.parse(err.lines[0]!);
    expect(parsed.err.name).toBe('Error');
    expect(parsed.err.message).toBe('boom');
    expect(parsed.err.code).toBe('E_TEST');
    expect(parsed.err.stack).toBeUndefined();
  });
});

describe('log.child()', () => {
  it('emits extra fields set in child', () => {
    const err = captureStream(process.stderr);
    log.child({ foo: 1 }).info('msg');
    err.restore();
    const parsed = JSON.parse(err.lines[0]!);
    expect(parsed.foo).toBe(1);
    expect(parsed.msg).toBe('msg');
  });

  it('merges extras from chained child calls', () => {
    const err = captureStream(process.stderr);
    log.child({ foo: 1 }).child({ bar: 2 }).info('msg');
    err.restore();
    const parsed = JSON.parse(err.lines[0]!);
    expect(parsed.foo).toBe(1);
    expect(parsed.bar).toBe(2);
  });

  it('fields override child extra on same key', () => {
    const err = captureStream(process.stderr);
    log.child({ foo: 1 }).info('msg', { foo: 2 });
    err.restore();
    const parsed = JSON.parse(err.lines[0]!);
    expect(parsed.foo).toBe(2);
  });

  it('redacts DATABASE_URL in child extra', () => {
    const err = captureStream(process.stderr);
    log.child({ url: 'postgres://user:secret@host/db' }).info('test');
    err.restore();
    const parsed = JSON.parse(err.lines[0]!);
    expect(parsed.url).toBe('[REDACTED]');
  });

  it('child calls are independent (immutability)', () => {
    const err = captureStream(process.stderr);
    const child1 = log.child({ instance: 'A' });
    const child2 = log.child({ instance: 'B' });
    child1.info('from A');
    child2.info('from B');
    err.restore();
    expect(err.lines.length).toBe(2);
    const parsedA = JSON.parse(err.lines[0]!);
    const parsedB = JSON.parse(err.lines[1]!);
    expect(parsedA.instance).toBe('A');
    expect(parsedB.instance).toBe('B');
  });
});
