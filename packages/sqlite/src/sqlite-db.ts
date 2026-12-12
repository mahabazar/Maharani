/**
 * Portable `Db` over Node's built-in SQLite (node:sqlite).
 *
 * Lives in packages/ (not tests/) because it is real production code: it backs
 * `next dev` and every automated test. Phase 1 moved it here so the test
 * directory is never traced into a deployment bundle.
 *
 * Same contract as the Turso adapter, so the whole test suite exercises the
 * interface Turso implements rather than a Cloudflare-specific one.
 *
 * Notably, migrations are now applied through the *shared* SQL splitter and the
 * `Db.exec()` path. That means all 65 tests, which build the real schema with
 * all 18 tables, 33 indexes and the FTS5 table, act as a correctness check on
 * the splitter and on the interface — evidence that transfers to Turso.
 */
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Db, DbResult, DbStatement } from '../../shared/src/db.ts';
import { splitSqlStatements } from '../../shared/src/sql.ts';

type Param = unknown;

/** Copy a null-prototype row into an ordinary object. */
function toPlainRow(row: unknown): Record<string, unknown> {
  const source = row as Record<string, unknown>;
  const copy: Record<string, unknown> = {};
  for (const key of Object.keys(source)) copy[key] = source[key];
  return copy;
}

class Statement implements DbStatement {
  readonly sql: string;
  readonly db: DatabaseSync;
  readonly params: Param[];

  constructor(db: DatabaseSync, sql: string, params: Param[] = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }

  bind(...params: Param[]): Statement {
    return new Statement(this.db, this.sql, params);
  }

  async first<T = Record<string, unknown>>(): Promise<T | null> {
    const row = this.db.prepare(this.sql).get(...(this.params as never[]));
    return row ? toPlainRow(row) as T : null;
  }

  async all<T = Record<string, unknown>>(): Promise<DbResult<T>> {
    const rows = this.db.prepare(this.sql).all(...(this.params as never[])) as Record<string, unknown>[];
    // node:sqlite hands back null-prototype objects; the Turso adapter returns
    // plain objects. Normalise so behaviour cannot differ between backends.
    return { results: (rows ?? []).map((row) => toPlainRow(row) as T), meta: { changes: 0, last_row_id: 0 } };
  }

  async run(): Promise<DbResult<never>> {
    const result = this.db.prepare(this.sql).run(...(this.params as never[]));
    return {
      results: [],
      meta: { changes: Number(result.changes ?? 0), last_row_id: Number(result.lastInsertRowid ?? 0) },
    };
  }
}

export class SqliteDb implements Db {
  readonly db: DatabaseSync;
  private depth = 0;

  constructor(path = ':memory:') {
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA foreign_keys = ON;');
  }

  /**
   * Build a database and apply every migration file in `directory`, in lexical
   * order. The caller supplies the path explicitly so no ambient filesystem
   * discovery is baked into the production bundle.
   */
  static migrated(directory: string): SqliteDb {
    const instance = new SqliteDb();
    SqliteDb.migratedInto(instance, directory);
    return instance;
  }

  /** Apply every migration file in `directory` to an existing database. */
  static migratedInto(instance: SqliteDb, directory: string): void {
    const files = readdirSync(/*turbopackIgnore: true*/ directory).filter((name) => name.endsWith('.sql')).sort();
    for (const file of files) {
      const script = readFileSync(/*turbopackIgnore: true*/ join(directory, file), 'utf8');
      for (const statement of splitSqlStatements(script)) instance.db.exec(statement);
    }
  }

  prepare(sql: string): Statement {
    return new Statement(this.db, sql);
  }

  /** Sequential + atomic, mirroring D1 and Hrana batch semantics. */
  async batch(statements: Statement[]): Promise<DbResult[]> {
    this.depth += 1;
    const savepoint = `sp_${this.depth}`;
    this.db.exec(`SAVEPOINT ${savepoint}`);
    const results: DbResult[] = [];
    try {
      for (const statement of statements) results.push(await statement.run());
      this.db.exec(`RELEASE ${savepoint}`);
    } catch (error) {
      this.db.exec(`ROLLBACK TO ${savepoint}`);
      this.db.exec(`RELEASE ${savepoint}`);
      throw error;
    } finally {
      this.depth -= 1;
    }
    return results;
  }

  async exec(sql: string): Promise<number> {
    this.db.exec(sql);
    return 0;
  }

  /** Synchronous escape hatch for test fixtures that need a value immediately. */
  all<T = unknown>(sql: string, ...params: Param[]): T[] {
    return this.db.prepare(sql).all(...(params as never[])) as T[];
  }

  get<T = unknown>(sql: string, ...params: Param[]): T | null {
    return (this.db.prepare(sql).get(...(params as never[])) ?? null) as T | null;
  }

  close(): void {
    this.db.close();
  }
}

/** Previous name, kept so existing imports and harnesses keep working. */
export { SqliteDb as SqliteD1 };
