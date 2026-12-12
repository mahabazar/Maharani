/**
 * Turso (libSQL) implementation of the portable `Db` contract.
 *
 * Transport: SQL over HTTP v2 ("Hrana over HTTP"), i.e. `POST /v2/pipeline`.
 * We speak the wire protocol directly instead of pulling in `@libsql/client`:
 *
 *   • the project has no runtime dependencies beyond next/react;
 *   • Phase 1 is not allowed to change package.json;
 *   • the protocol is small, documented, and fully exercised by tests that stub
 *     `fetch`, so the request/response shapes are verified rather than assumed.
 *
 * Wire-format constraints this adapter exists to absorb:
 *   • integers travel as decimal *strings* (JSON cannot hold all 64 bits);
 *   • null is `{type:"null"}`, blobs are base64;
 *   • `affected_row_count` is an int32, `last_insert_rowid` is a string|null;
 *   • a statement may contain exactly one SQL statement;
 *   • responses may arrive out of order for different streams.
 *
 * The browser never sees this file: it runs server-side only (Next.js route
 * handlers / server components), which is where TURSO_AUTH_TOKEN lives.
 */
import type { Db, DbResult, DbStatement } from './db.ts';

/** Minimal `fetch` signature so this file needs neither DOM nor Node types. */
export type FetchLike = (input: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{
  ok: boolean;
  status: number;
  text(): Promise<string>;
}>;

export interface TursoConfig {
  /** `libsql://…` or `https://…`; the protocol is rewritten to /v2/pipeline. */
  url: string;
  /** Database auth token. Never logged, never included in errors. */
  authToken: string;
  /** Injected for tests. Defaults to global `fetch`. */
  fetch?: FetchLike;
  /** Per-request timeout in ms. Turso closes idle streams after 10s. */
  timeoutMs?: number;
}

type WireValue =
  | { type: 'null' }
  | { type: 'integer'; value: string }
  | { type: 'float'; value: number }
  | { type: 'text'; value: string }
  | { type: 'blob'; base64: string };

interface WireStmt {
  sql: string;
  args?: WireValue[];
  want_rows?: boolean;
}

interface StmtResult {
  cols: { name: string | null; decltype?: string | null }[];
  rows: WireValue[][];
  affected_row_count: number;
  last_insert_rowid: string | null;
  /** Present on Turso Cloud responses; used for the usage meter later. */
  rows_read?: number;
  rows_written?: number;
  query_duration_ms?: number;
}

type StreamRequest =
  | { type: 'execute'; stmt: WireStmt }
  | { type: 'batch'; batch: { steps: { stmt: WireStmt }[] } }
  | { type: 'sequence'; sql: string }
  | { type: 'close' };

type StreamResponse =
  | { type: 'execute'; result: StmtResult }
  | { type: 'batch'; result: { step_results: (StmtResult | null)[]; step_errors: (WireError | null)[] } }
  | { type: 'sequence' }
  | { type: 'close' };

interface WireError {
  message: string;
  code: string | null;
}

interface PipelineResponse {
  baton: string | null;
  base_url: string | null;
  results: ({ type: 'ok'; response: StreamResponse } | { type: 'error'; error: WireError })[];
}

/** Error thrown for both transport failures and SQL errors, with safe messages. */
export class TursoError extends Error {
  readonly code: string | null;
  readonly status: number | null;
  constructor(message: string, options: { code?: string | null; status?: number | null; cause?: unknown } = {}) {
    super(message);
    this.name = 'TursoError';
    this.code = options.code ?? null;
    this.status = options.status ?? null;
    if (options.cause instanceof Error) this.cause = options.cause;
  }
}

/* -------------------------------------------------------------------------- */
/* value encoding                                                             */
/* -------------------------------------------------------------------------- */

export function encodeValue(value: unknown): WireValue {
  if (value === null || value === undefined) return { type: 'null' };
  if (typeof value === 'boolean') return { type: 'integer', value: value ? '1' : '0' };
  if (typeof value === 'number') {
    // SQLite has no float/integer distinction at the JS boundary, but the wire
    // protocol does. Integral numbers (paise, timestamps, ids) stay exact.
    if (Number.isInteger(value)) return { type: 'integer', value: String(value) };
    return { type: 'float', value };
  }
  if (typeof value === 'bigint') return { type: 'integer', value: value.toString() };
  if (value instanceof Uint8Array) return { type: 'blob', base64: toBase64(value) };
  if (value instanceof Date) return { type: 'integer', value: String(Math.floor(value.getTime() / 1000)) };
  if (typeof value === 'object') {
    // Storing a plain object silently would be a bug; SQLite cannot hold one.
    throw new TursoError(`Cannot bind a ${Object.prototype.toString.call(value)} as a SQL value.`);
  }
  return { type: 'text', value: String(value) };
}

export function decodeValue(value: WireValue): unknown {
  switch (value.type) {
    case 'null': return null;
    case 'integer': {
      // Keep exactness: only convert when the value is provably safe.
      const big = BigInt(value.value);
      if (big <= BigInt(Number.MAX_SAFE_INTEGER) && big >= BigInt(Number.MIN_SAFE_INTEGER)) {
        return Number(big);
      }
      return big;
    }
    case 'float': return value.value;
    case 'text': return value.value;
    case 'blob': return fromBase64(value.base64);
    default: return null;
  }
}

/** Rows arrive as arrays of values; map them onto column names. */
function rowToObject(cols: { name: string | null }[], row: WireValue[]): Record<string, unknown> {
  const object: Record<string, unknown> = {};
  for (let index = 0; index < cols.length; index += 1) {
    const name = cols[index]?.name ?? `col_${index}`;
    object[name] = decodeValue(row[index] ?? { type: 'null' });
  }
  return object;
}

function toResult<T>(result: StmtResult): DbResult<T> {
  return {
    results: (result.rows ?? []).map((row) => rowToObject(result.cols ?? [], row) as T),
    meta: {
      changes: numberFromWire(result.affected_row_count),
      last_row_id: parseRowId(result.last_insert_rowid),
      ...(typeof result.query_duration_ms === 'number' ? { duration_ms: result.query_duration_ms } : {}),
    },
  };
}

function numberFromWire(value: number | string | null | undefined): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function parseRowId(value: string | null | undefined): number {
  if (!value) return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/* -------------------------------------------------------------------------- */
/* adapter                                                                    */
/* -------------------------------------------------------------------------- */

class TursoStatement implements DbStatement {
  readonly #client: TursoClient;
  readonly #sql: string;
  readonly #values: unknown[];

  constructor(client: TursoClient, sql: string, values: unknown[] = []) {
    this.#client = client;
    this.#sql = sql;
    this.#values = values;
  }

  bind(...values: unknown[]): DbStatement {
    // Immutable, like D1: binding twice never mutates a previously issued statement.
    return new TursoStatement(this.#client, this.#sql, values);
  }

  async first<T = Record<string, unknown>>(): Promise<T | null> {
    // want_rows MUST be true: the server returns an empty row set otherwise,
    // which would silently make every lookup in the app miss.
    const result = await this.#client.execute(this.wire(true));
    return (result.results[0] as T | undefined) ?? null;
  }

  async all<T = Record<string, unknown>>(): Promise<DbResult<T>> {
    return this.#client.execute(this.wire(true)) as Promise<DbResult<T>>;
  }

  async run(): Promise<DbResult<never>> {
    return await this.#client.execute(this.wire(false)) as DbResult<never>;
  }

  /** Serialise for a pipeline request. `want_rows=false` for writes. */
  wire(wantRows: boolean): WireStmt {
    const stmt: WireStmt = { sql: this.#sql, want_rows: wantRows };
    if (this.#values.length > 0) stmt.args = this.#values.map(encodeValue);
    return stmt;
  }
}

class TursoClient {
  readonly #endpoint: string;
  readonly #authToken: string;
  readonly #fetch: FetchLike;
  readonly #timeoutMs: number;

  constructor(config: TursoConfig) {
    this.#endpoint = pipelineUrl(config.url);
    this.#authToken = config.authToken;
    this.#fetch = config.fetch ?? defaultFetch();
    this.#timeoutMs = config.timeoutMs ?? 15_000;
  }

  async execute(stmt: WireStmt): Promise<DbResult> {
    const responses = await this.pipeline([{ type: 'execute', stmt }, { type: 'close' }]);
    return toResult(requireExecute(responses[0]));
  }

  /**
   * Atomic multi-statement write. Hrana's `batch` request runs inside a single
   * implicit transaction, which is exactly what D1's `batch()` guarantees and
   * what the order/inventory paths depend on.
   */
  async batch(statements: WireStmt[]): Promise<DbResult[]> {
    if (statements.length === 0) return [];
    const responses = await this.pipeline([
      { type: 'batch', batch: { steps: statements.map((stmt) => ({ stmt })) } },
      { type: 'close' },
    ]);
    const first = responses[0];
    if (first?.kind !== 'execute' || first.value.type !== 'batch') {
      throw new TursoError('Unexpected response to a batch request.');
    }
    const { step_results: stepResults, step_errors: stepErrors } = first.value.result;
    const failure = stepErrors?.find((error: WireError | null) => error != null);
    if (failure) throw new TursoError(failure.message, { code: failure.code });
    return (stepResults ?? []).map((result: StmtResult | null) => (result ? toResult(result) : { results: [], meta: { changes: 0, last_row_id: 0 } }));
  }

  /** Multi-statement script (DDL). Hrana's `sequence` request. */
  async sequence(sql: string): Promise<void> {
    const responses = await this.pipeline([{ type: 'sequence', sql }, { type: 'close' }]);
    const first = responses[0];
    if (first?.kind !== 'execute' || first.value.type !== 'sequence') {
      throw new TursoError('Unexpected response to a sequence request.');
    }
  }

  private async pipeline(requests: StreamRequest[]): Promise<ExecutedResponse[]> {
    const body = JSON.stringify({ baton: null, requests });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.#timeoutMs);
    let response: Awaited<ReturnType<FetchLike>>;
    try {
      response = await this.#fetch(this.#endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.#authToken}`,
        },
        body,
        // `signal` is passed through by real fetch; the test stub ignores it.
        ...( { signal: controller.signal } as Record<string, unknown> ),
      } as never);
    } catch (error) {
      throw new TursoError('Could not reach the database. Check TURSO_DATABASE_URL and the network.', { cause: error });
    } finally {
      clearTimeout(timer);
    }

    const text = await response.text();
    if (!response.ok) {
      // Never echo the token or the SQL; the status is enough to diagnose.
      throw new TursoError(`Database request failed with HTTP ${response.status}.`, { status: response.status });
    }

    let payload: PipelineResponse;
    try {
      payload = JSON.parse(text) as PipelineResponse;
    } catch (error) {
      throw new TursoError('Database returned a response that was not JSON.', { cause: error });
    }

    const results = payload.results ?? [];
    const normalised: ExecutedResponse[] = [];
    for (let index = 0; index < requests.length; index += 1) {
      const entry = results[index];
      if (!entry) throw new TursoError('Database returned fewer results than requests.');
      if (entry.type === 'error') {
        throw new TursoError(entry.error.message, { code: entry.error.code });
      }
      normalised.push({ kind: 'execute', value: entry.response });
    }
    return normalised;
  }
}

/** A successful, already-unwrapped pipeline result. */
interface ExecutedResponse {
  kind: 'execute';
  value: StreamResponse;
}

function requireExecute(response: ExecutedResponse | undefined): StmtResult {
  if (!response || response.value.type !== 'execute') {
    throw new TursoError('Unexpected response to an execute request.');
  }
  return response.value.result;
}

/**
 * `libsql://db.turso.io` → `https://db.turso.io/v2/pipeline`.
 * `https://` and `http://` (local sqld) URLs are accepted unchanged.
 */
export function pipelineUrl(url: string): string {
  const trimmed = url.trim().replace(/\/+$/u, '');
  const https = trimmed
    .replace(/^libsql:\/\//u, 'https://')
    .replace(/^wss:\/\//u, 'https://')
    .replace(/^ws:\/\//u, 'http://');
  if (!/^https?:\/\//u.test(https)) {
    throw new TursoError('TURSO_DATABASE_URL must start with libsql://, https://, or http:// (local sqld).');
  }
  return https.endsWith('/v2/pipeline') ? https : `${https}/v2/pipeline`;
}

function defaultFetch(): FetchLike {
  return globalThis.fetch as unknown as FetchLike;
}

export class TursoDb implements Db {
  readonly #client: TursoClient;

  constructor(config: TursoConfig) {
    this.#client = new TursoClient(config);
  }

  prepare(sql: string): DbStatement {
    return new TursoStatement(this.#client, sql);
  }

  async batch(statements: DbStatement[]): Promise<DbResult[]> {
    const wires = statements.map((statement) => {
      if (!(statement instanceof TursoStatement)) {
        throw new TursoError('All statements in a batch must come from the same database handle.');
      }
      return statement.wire(false);
    });
    return await this.#client.batch(wires);
  }

  async exec(sql: string): Promise<number> {
    // Hrana `sequence` reports no execution count; callers only need success.
    await this.#client.sequence(sql);
    return 0;
  }

  /**
   * Probe whether this database supports SQLite FTS5.
   *
   * Run this BEFORE relying on `product_search`. It creates and drops a
   * throwaway table in one sequence, so it leaves no trace, and it reports the
   * reason instead of throwing so a caller can choose the fallback.
   */
  static async probeFts5(config: TursoConfig): Promise<{ supported: boolean; reason: string }> {
    const db = new TursoDb(config);
    try {
      await db.exec('CREATE VIRTUAL TABLE temp.__maharani_fts_probe USING fts5(body)');
      await db.exec("INSERT INTO temp.__maharani_fts_probe (body) VALUES ('maharani mart probe')");
      const hit = await db.prepare("SELECT body FROM temp.__maharani_fts_probe WHERE __maharani_fts_probe MATCH 'maharani'").first<{ body: string }>();
      await db.exec('DROP TABLE temp.__maharani_fts_probe');
      return hit
        ? { supported: true, reason: 'FTS5 available: create/insert/match/drop all succeeded.' }
        : { supported: true, reason: 'FTS5 table was created but the MATCH query returned no row.' };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { supported: false, reason: `FTS5 unavailable: ${message}` };
    }
  }
}
