/**
 * Portable SQLite database contract.
 *
 * Why this file exists
 * --------------------
 * The domain code in `apps/api` was written against Cloudflare's `D1Database`.
 * That API happens to be a very small, very normal shape: prepare → bind →
 * first/all/run, plus batch and exec. Rather than rewrite 21 files and ~250 call
 * sites to move the app off D1, we declare that shape once, here, and make every
 * backend conform to it.
 *
 * Implementations (see below) are interchangeable:
 *   • Turso        — production, over libSQL's Hrana-over-HTTP protocol
 *   • SQLite       — local development and the whole test suite (node:sqlite)
 *   • D1Database   — Cloudflare, still structurally compatible
 *
 * Deliberately *not* included: interactive transactions. Opening `BEGIN` on one
 * request and `COMMIT` on another is impossible over HTTP, so the codebase never
 * does it — atomicity always comes from `batch()`, which is a real transaction
 * on all three backends.
 *
 * This module is runtime-neutral: no Node, no browser, no Workers globals.
 */

/** Parameters accepted by `bind()`. Matches what SQLite can actually store. */
export type DbValue = string | number | bigint | boolean | null | Uint8Array;

/** Row metadata returned by a write. Mirrors D1's `meta` so call sites keep working. */
export interface DbMeta {
  /** Rows changed by this statement; 0 for statements that modify nothing. */
  changes: number;
  /** ROWID of the last insert, or 0 when the statement inserted nothing. */
  last_row_id: number;
  /**
   * Server-reported timing in milliseconds, when the backend provides it.
   * Never used for correctness — purely diagnostic.
   */
  duration_ms?: number;
}

/** Result of a statement that may return rows. */
export interface DbResult<T = Record<string, unknown>> {
  /** Always an array (possibly empty), never null — call sites rely on that. */
  results: T[];
  meta: DbMeta;
}

/** A prepared statement. `bind()` returns the same shape, so it chains. */
export interface DbStatement {
  /**
   * Bind positional parameters (`?`). Values are stored, not executed.
   *
   * Declared as `unknown[]` on purpose: the pre-existing call sites pass values
   * from loosely-typed query builders, and narrowing the signature would force
   * edits across ~158 call sites for no safety gain. The concrete adapters
   * validate each value when encoding it.
   */
  bind(...values: unknown[]): DbStatement;
  /** First row, or null. */
  first<T = Record<string, unknown>>(): Promise<T | null>;
  /** All rows. */
  all<T = Record<string, unknown>>(): Promise<DbResult<T>>;
  /** Execute without reading rows; returns change counts. */
  run(): Promise<DbResult<never>>;
}

/** The database handle passed to the API as `env.DB`. */
export interface Db {
  prepare(sql: string): DbStatement;
  /**
   * Execute several statements atomically, in order. If any statement fails the
   * whole batch rolls back and the promise rejects. Returns one result per
   * statement, in order.
   */
  batch(statements: DbStatement[]): Promise<DbResult[]>;
  /**
   * Run a semicolon-separated SQL script (schema setup). No parameters, no rows.
   */
  exec(sql: string): Promise<number>;
}
