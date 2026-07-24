import { log } from '../log.js';

export type ValidationResult = { ok: true } | { ok: false; reason: string };

// Statement node keys that are allowed at any nesting level.
// Anything else ending in 'Stmt' (anywhere in the AST) is rejected.
const ALLOWED_STMT_KEYS = new Set(['SelectStmt', 'ExplainStmt']);

type LibPgQueryModule = typeof import('libpg-query');
let pgQueryModule: LibPgQueryModule | null = null;
let moduleLoadAttempted = false;
let warnedFallbackOnce = false;

async function ensureModule(): Promise<LibPgQueryModule | null> {
  if (pgQueryModule !== null) return pgQueryModule;
  if (moduleLoadAttempted) return null;
  moduleLoadAttempted = true;
  try {
    pgQueryModule = await import('libpg-query');
    return pgQueryModule;
  } catch (err) {
    if (!warnedFallbackOnce) {
      log.warn(
        'libpg-query not available, using regex fallback validator. ' +
          'The fallback is a defense-in-depth safety net — install libpg-query for full AST validation.',
        { err: err as Error },
      );
      warnedFallbackOnce = true;
    }
    return null;
  }
}

export function containsForbiddenStmt(node: unknown): string | null {
  if (node === null || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = containsForbiddenStmt(item);
      if (found) return found;
    }
    return null;
  }
  const obj = node as Record<string, unknown>;
  for (const [key, value] of Object.entries(obj)) {
    if (key.endsWith('Stmt') && !ALLOWED_STMT_KEYS.has(key)) {
      return key;
    }
    const found = containsForbiddenStmt(value);
    if (found) return found;
  }
  return null;
}

type ParseResult = {
  version?: number;
  stmts?: Array<{ stmt?: unknown }>;
};

export async function validateViaAst(sql: string): Promise<ValidationResult> {
  const mod = await ensureModule();
  if (mod === null) {
    return validateViaRegex(sql);
  }
  try {
    const parseResult = (await mod.parse(sql)) as ParseResult;
    const stmts = parseResult.stmts ?? [];
    if (stmts.length === 0) {
      return { ok: false, reason: 'Empty SQL' };
    }
    if (stmts.length > 1) {
      return { ok: false, reason: 'Multi-statement SQL not allowed' };
    }
    const forbidden = containsForbiddenStmt(stmts);
    if (forbidden !== null) {
      return { ok: false, reason: `Forbidden statement type: ${forbidden}` };
    }
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, reason: `Parse error: ${message}` };
  }
}

const COMMENT_LINE = /--.*$/gm;
const COMMENT_BLOCK = /\/\*[\s\S]*?\*\//g;
const STRING_LITERAL = /'(?:[^']|'')*'/g;
// `into` catches `SELECT * INTO new_table FROM src` (table-creating shortcut).
// `INSERT INTO` is already covered by `insert`.
const FORBIDDEN_KEYWORDS =
  /\b(insert|update|delete|drop|create|alter|truncate|copy|grant|revoke|merge|set|reset|into)\b/;

export function validateViaRegex(sql: string): ValidationResult {
  if (typeof sql !== 'string' || sql.trim() === '') {
    return { ok: false, reason: 'Empty SQL' };
  }
  let cleaned = sql.replace(COMMENT_LINE, '').replace(COMMENT_BLOCK, '');
  cleaned = cleaned.replace(STRING_LITERAL, "''");
  cleaned = cleaned.toLowerCase().trim();
  if (cleaned === '') {
    return { ok: false, reason: 'Empty SQL after stripping comments' };
  }
  const withoutTrailing = cleaned.replace(/;\s*$/, '');
  if (withoutTrailing.includes(';')) {
    return { ok: false, reason: 'Multi-statement SQL not allowed (regex)' };
  }
  const firstToken = withoutTrailing.split(/\s+/)[0] ?? '';
  if (firstToken !== 'select' && firstToken !== 'explain' && firstToken !== 'with') {
    return { ok: false, reason: `First token must be SELECT/EXPLAIN/WITH, got: ${firstToken}` };
  }
  const match = FORBIDDEN_KEYWORDS.exec(withoutTrailing);
  if (match !== null) {
    return { ok: false, reason: `Forbidden keyword: ${match[1] ?? ''}` };
  }
  return { ok: true };
}

export async function isReadOnlyQuery(sql: string): Promise<ValidationResult> {
  return validateViaAst(sql);
}
