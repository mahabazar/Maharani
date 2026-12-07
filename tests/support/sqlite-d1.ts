/**
 * Minimal D1Database adapter over Node's built-in SQLite (node:sqlite).
 *
 * The real migration files are applied, so every API test exercises the actual
 * schema (constraints, checks, unique indexes) without Cloudflare.
 */
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

type Param = unknown;

interface Meta {
  changes: number;
  last_row_id: number;
  duration: number;
}

class Statement {
  readonly sql: string;
  readonly db: DatabaseSync;
  readonly params: Param[];

  constructor(db: DatabaseSync, sql: string, params: Param[] = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }

  bind(...params: Param[]): Statement {
    return new Statement(this.db, this.sql, params.map((value) => (value === undefined ? null : value)));
  }

  async first<T = unknown>(): Promise<T | null> {
    const row = this.db.prepare(this.sql).get(...(this.params as never[]));
    return (row ?? null) as T | null;
  }

  async all<T = unknown>() {
    const rows = this.db.prepare(this.sql).all(...(this.params as never[])) as T[];
    return { results: rows, success: true, meta: { changes: 0, last_row_id: 0, duration: 0 } };
  }

  async run(): Promise<Meta> {
    const result = this.db.prepare(this.sql).run(...(this.params as never[]));
    return {
      changes: Number(result.changes ?? 0),
      last_row_id: Number(result.lastInsertRowid ?? 0),
      duration: 0,
    };
  }
}

export class SqliteD1 {
  readonly db: DatabaseSync;
  private depth = 0;

  constructor(path = ':memory:') {
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA foreign_keys = ON;');
  }

  static migrated(): SqliteD1 {
    const instance = new SqliteD1();
    const dir = join(root, 'migrations');
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.sql')).sort()) {
      instance.db.exec(readFileSync(join(dir, file), 'utf8'));
    }
    return instance;
  }

  prepare(sql: string): Statement {
    return new Statement(this.db, sql);
  }

  /** D1 batches are sequential + atomic; mirror that with a SAVEPOINT. */
  async batch(statements: Statement[]) {
    this.depth += 1;
    const savepoint = `sp_${this.depth}`;
    this.db.exec(`SAVEPOINT ${savepoint}`);
    const results: Meta[] = [];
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

  exec(sql: string): void {
    this.db.exec(sql);
  }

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
