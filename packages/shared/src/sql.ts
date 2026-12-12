/**
 * SQL script splitting.
 *
 * Needed because no backend will accept our migration files as-is:
 *   • `node:sqlite`'s `exec()` happily runs a multi-statement script;
 *   • Hrana (Turso) rejects a statement containing more than one statement;
 *   • D1's `exec()` behaves like SQLite's.
 *
 * A naive `split(';')` is wrong: the schema contains semicolons inside string
 * literals (`DEFAULT '{"a":1}'`), inside `--` comments, and inside block
 * comments. This splitter tracks string, identifier, line-comment and
 * block-comment state so those semicolons are preserved.
 *
 * It is intentionally tiny and dependency-free so it can run in Node, a Worker,
 * a Vercel function and the browser alike.
 */

type State = 'plain' | 'single' | 'double' | 'backtick' | 'line-comment' | 'block-comment';

/**
 * Split a SQL script into individual statements.
 *
 * Trailing/leading whitespace is trimmed and comment-only fragments are dropped,
 * because `sqlite3_prepare` treats a lone `-- comment` as an empty statement
 * (harmless) while Hrana reports it as an error (not harmless).
 */
export function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = '';
  let state: State = 'plain';

  for (let index = 0; index < sql.length; index += 1) {
    const char = sql[index];
    const next = sql[index + 1];

    switch (state) {
      case 'plain': {
        if (char === '-' && next === '-') {
          state = 'line-comment';
          current += char;
          break;
        }
        if (char === '/' && next === '*') {
          state = 'block-comment';
          current += char;
          break;
        }
        if (char === "'") {
          state = 'single';
          current += char;
          break;
        }
        if (char === '"') {
          state = 'double';
          current += char;
          break;
        }
        if (char === '`') {
          state = 'backtick';
          current += char;
          break;
        }
        if (char === ';') {
          push(statements, current);
          current = '';
          break;
        }
        current += char;
        break;
      }

      case 'single': {
        // '' escapes a quote inside a literal; read both characters at once.
        if (char === "'" && next === "'") {
          current += "''";
          index += 1;
          break;
        }
        if (char === "'") state = 'plain';
        current += char;
        break;
      }

      case 'double': {
        if (char === '"' && next === '"') {
          current += '""';
          index += 1;
          break;
        }
        if (char === '"') state = 'plain';
        current += char;
        break;
      }

      case 'backtick': {
        if (char === '`') state = 'plain';
        current += char;
        break;
      }

      case 'line-comment': {
        current += char;
        if (char === '\n') state = 'plain';
        break;
      }

      case 'block-comment': {
        current += char;
        if (char === '*' && next === '/') {
          current += '/';
          index += 1;
          state = 'plain';
        }
        break;
      }
    }
  }

  push(statements, current);
  return statements;
}

function push(into: string[], fragment: string): void {
  const trimmed = fragment.trim();
  if (!trimmed) return;
  if (!hasExecutableContent(trimmed)) return;
  into.push(trimmed);
}

/**
 * True when a fragment contains anything other than whitespace and comments.
 * Catches trailing comment blocks at the end of a migration file.
 */
export function hasExecutableContent(fragment: string): boolean {
  let state: State = 'plain';
  for (let index = 0; index < fragment.length; index += 1) {
    const char = fragment[index];
    const next = fragment[index + 1];

    switch (state) {
      case 'plain':
        if (char === '-' && next === '-') { state = 'line-comment'; break; }
        if (char === '/' && next === '*') { state = 'block-comment'; break; }
        if (char === "'") { state = 'single'; break; }
        if (char === '"') { state = 'double'; break; }
        if (char === '`') { state = 'backtick'; break; }
        if (!/\s/u.test(char)) return true;
        break;
      case 'single':
        if (char === "'" && next === "'") { index += 1; break; }
        if (char === "'") state = 'plain';
        break;
      case 'double':
        if (char === '"' && next === '"') { index += 1; break; }
        if (char === '"') state = 'plain';
        break;
      case 'backtick':
        if (char === '`') state = 'plain';
        break;
      case 'line-comment':
        if (char === '\n') state = 'plain';
        break;
      case 'block-comment':
        if (char === '*' && next === '/') { index += 1; state = 'plain'; }
        break;
    }
  }
  return false;
}
