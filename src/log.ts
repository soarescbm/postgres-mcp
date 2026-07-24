type Level = 'info' | 'warn' | 'error';

type Fields = Record<string, unknown>;

export type Logger = {
  info: (msg: string, fields?: Fields) => void;
  warn: (msg: string, fields?: Fields) => void;
  error: (msg: string, fields?: Fields) => void;
  child: (extra: Fields) => Logger;
};

const POSTGRES_URL_RE = /postgres(?:ql)?:\/\/[^\s'"]+/gi;

function redact(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.replace(POSTGRES_URL_RE, '[REDACTED]');
  }
  if (value instanceof Error) {
    const errAsAny = value as Error & { code?: unknown };
    const out: Record<string, unknown> = {
      name: value.name,
      message: typeof value.message === 'string' ? value.message.replace(POSTGRES_URL_RE, '[REDACTED]') : value.message,
    };
    if (typeof errAsAny.code === 'string') {
      out.code = errAsAny.code;
    }
    return out;
  }
  if (Array.isArray(value)) {
    return value.map(redact);
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = redact(v);
    }
    return out;
  }
  return value;
}

function emit(level: Level, msg: string, fields?: Fields): void {
  const sanitizedMsg = msg.replace(POSTGRES_URL_RE, '[REDACTED]');
  const sanitizedFields = fields ? (redact(fields) as Fields) : undefined;
  const payload: Record<string, unknown> = {
    ...(sanitizedFields ?? {}),
    timestamp: new Date().toISOString(),
    level,
    msg: sanitizedMsg,
  };
  process.stderr.write(JSON.stringify(payload) + '\n');
}

function createLogger(extra: Fields = {}): Logger {
  const mergeAndEmit = (level: Level, msg: string, fields?: Fields): void => {
    emit(level, msg, fields ? { ...extra, ...fields } : extra);
  };
  return {
    info: (msg, fields) => mergeAndEmit('info', msg, fields),
    warn: (msg, fields) => mergeAndEmit('warn', msg, fields),
    error: (msg, fields) => mergeAndEmit('error', msg, fields),
    child: (newExtra) => createLogger({ ...extra, ...newExtra }),
  };
}

export const log: Logger = createLogger();
