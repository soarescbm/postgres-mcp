import { describe, it, expect } from 'vitest';
import { isReadOnlyQuery, validateViaRegex, containsForbiddenStmt } from '../../src/db/sql-validator.js';

describe('isReadOnlyQuery (AST mode)', () => {
  describe('accepted', () => {
    it.each([
      ['SELECT 1', 'SELECT 1'],
      ['SELECT * FROM users WHERE id = $1', 'parametrized SELECT'],
      ['EXPLAIN SELECT * FROM users', 'EXPLAIN'],
      ['EXPLAIN (FORMAT JSON) SELECT 1', 'EXPLAIN with options'],
      ['EXPLAIN ANALYZE SELECT 1', 'EXPLAIN ANALYZE'],
      [
        'WITH users_cte AS (SELECT id FROM users) SELECT * FROM users_cte',
        'CTE with SELECT',
      ],
      [
        'SELECT * FROM users WHERE id IN (SELECT user_id FROM admins)',
        'SELECT with subquery',
      ],
      [
        'SELECT u.name FROM users u JOIN orders o ON o.user_id = u.id',
        'SELECT with JOIN',
      ],
      [
        'SELECT name, row_number() OVER (ORDER BY id) FROM users',
        'SELECT with window function',
      ],
      ['SELECT count(*) FROM users', 'SELECT with aggregate'],
      [`SELECT 'DROP TABLE' AS s`, 'string literal containing forbidden keyword'],
      [
        `SELECT 1 -- ; DELETE FROM users`,
        'trailing comment that looks like multi-statement',
      ],
    ])('accepts: %s', async (sql, _label) => {
      const result = await isReadOnlyQuery(sql);
      expect(result.ok, `expected accepted for: ${sql}; reason: ${result.ok ? '' : result.reason}`).toBe(true);
    });
  });

  describe('rejected', () => {
    it.each([
      ['INSERT INTO users VALUES (1)', 'InsertStmt'],
      [`UPDATE users SET name = 'x'`, 'UpdateStmt'],
      ['DELETE FROM users', 'DeleteStmt'],
      ['DROP TABLE users', 'DropStmt'],
      ['CREATE TABLE x ()', 'CreateStmt'],
      ['ALTER TABLE users ADD COLUMN x int', 'AlterTableStmt'],
      ['TRUNCATE users', 'TruncateStmt'],
      ['COPY users FROM STDIN', 'CopyStmt'],
      ['GRANT SELECT ON users TO public', 'GrantStmt'],
      ['REVOKE ALL ON users FROM public', 'GrantStmt (revoke)'],
      [
        'MERGE INTO target t USING source s ON t.id = s.id WHEN MATCHED THEN DELETE',
        'MergeStmt',
      ],
      ['SET search_path = public', 'VariableSetStmt'],
      ['SET SESSION AUTHORIZATION evil_user', 'VariableSetStmt (session auth)'],
      ['SET ROLE postgres', 'VariableSetStmt (role escalation)'],
      ['RESET ALL', 'VariableSetStmt (reset)'],
      ['CALL my_procedure()', 'CallStmt'],
      ['DO $$ BEGIN PERFORM 1; END $$', 'DoStmt'],
      ['BEGIN', 'TransactionStmt (begin)'],
      ['COMMIT', 'TransactionStmt (commit)'],
      ['ROLLBACK', 'TransactionStmt (rollback)'],
      [
        'WITH x AS (DELETE FROM users RETURNING *) SELECT * FROM x',
        'CTE with DELETE — adversarial',
      ],
      ['SELECT 1; DELETE FROM users', 'multi-statement (SELECT + DELETE)'],
      ['SELECT 1; SELECT 2', 'multi-statement (SELECT + SELECT)'],
      ['', 'empty'],
      ['   \n  ', 'whitespace only'],
      ['SELE FROM x', 'syntax error'],
    ])('rejects: %s', async (sql, _label) => {
      const result = await isReadOnlyQuery(sql);
      expect(result.ok, `expected rejected for: ${sql}`).toBe(false);
      if (!result.ok) {
        expect(typeof result.reason).toBe('string');
        expect(result.reason.length).toBeGreaterThan(0);
      }
    });
  });
});

describe('validateViaRegex (fallback mode)', () => {
  it('accepts SELECT', () => {
    expect(validateViaRegex('SELECT 1').ok).toBe(true);
  });

  it('accepts EXPLAIN', () => {
    expect(validateViaRegex('EXPLAIN SELECT 1').ok).toBe(true);
  });

  it('accepts WITH', () => {
    expect(validateViaRegex('WITH x AS (SELECT 1) SELECT * FROM x').ok).toBe(true);
  });

  it('rejects empty', () => {
    expect(validateViaRegex('').ok).toBe(false);
    expect(validateViaRegex('   ').ok).toBe(false);
  });

  it('rejects DELETE', () => {
    expect(validateViaRegex('DELETE FROM users').ok).toBe(false);
  });

  it('rejects SET', () => {
    expect(validateViaRegex('SET search_path = public').ok).toBe(false);
  });

  it('rejects multi-statement', () => {
    expect(validateViaRegex('SELECT 1; DELETE FROM users').ok).toBe(false);
    expect(validateViaRegex('SELECT 1; SELECT 2').ok).toBe(false);
  });

  it('rejects SELECT INTO (table-creating shortcut)', () => {
    const result = validateViaRegex('SELECT * INTO new_table FROM old_table');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toMatch(/into/i);
    }
  });

  it('rejects DML hidden behind a block comment after stripping', () => {
    // `/* SELECT */ DELETE FROM t` → cleaned to ` DELETE FROM t` → first token rejects.
    const result = validateViaRegex('/* SELECT */ DELETE FROM t');
    expect(result.ok).toBe(false);
  });

  it('strips comments before keyword detection', () => {
    expect(validateViaRegex('SELECT 1 -- DELETE FROM users').ok).toBe(true);
  });

  it('strips string literals before keyword detection', () => {
    expect(validateViaRegex(`SELECT 'DROP TABLE' AS s`).ok).toBe(true);
  });

  it('DOCUMENTED LIMITATION: regex falls for CTE with embedded mutation', () => {
    // This is the regex fallback's known weakness — it cannot parse CTE structure.
    // It looks at "WITH" as first token and then scans for forbidden keywords.
    // "DELETE" inside the CTE is detected by the keyword scan, so this particular case
    // happens to be rejected. But more subtle adversarials (e.g., quoted statements
    // assembled at runtime) would slip through. The AST mode is the safe path.
    const result = validateViaRegex(
      'WITH x AS (DELETE FROM users RETURNING *) SELECT * FROM x',
    );
    // Regex catches DELETE keyword -> rejects (lucky here)
    expect(result.ok).toBe(false);
  });
});

describe('containsForbiddenStmt', () => {
  it('returns null for non-objects', () => {
    expect(containsForbiddenStmt(null)).toBeNull();
    expect(containsForbiddenStmt(42)).toBeNull();
    expect(containsForbiddenStmt('text')).toBeNull();
  });

  it('detects DeleteStmt nested in CTE structure', () => {
    const tree = {
      stmts: [
        {
          stmt: {
            SelectStmt: {
              withClause: {
                ctes: [{ CommonTableExpr: { ctequery: { DeleteStmt: {} } } }],
              },
            },
          },
        },
      ],
    };
    expect(containsForbiddenStmt(tree)).toBe('DeleteStmt');
  });

  it('does not flag allowed SelectStmt or ExplainStmt', () => {
    expect(containsForbiddenStmt({ SelectStmt: { x: 1 } })).toBeNull();
    expect(containsForbiddenStmt({ ExplainStmt: { query: { SelectStmt: {} } } })).toBeNull();
  });
});
