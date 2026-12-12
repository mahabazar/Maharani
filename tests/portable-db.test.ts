/**
 * Tests for the portable SQL layer: the script splitter and the Turso adapter.
 *
 * The Turso tests use a stub `fetch` that records the exact request bodies and
 * replays protocol-accurate responses taken from the Hrana/libSQL HTTP v2 spec.
 * That makes the wire format itself the thing under test — no network, no
 * credentials, and the assertions fail if we send the wrong shape.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { splitSqlStatements, hasExecutableContent } from '../packages/shared/src/sql.ts';
import { TursoDb, TursoError, encodeValue, decodeValue, pipelineUrl } from '../packages/shared/src/turso-db.ts';

/* -------------------------------------------------------------------------- */
/* splitter                                                                   */
/* -------------------------------------------------------------------------- */

test('splitter: separates statements on top-level semicolons', () => {
  const statements = splitSqlStatements('CREATE TABLE a (x); CREATE TABLE b (y);');
  assert.deepEqual(statements, ['CREATE TABLE a (x)', 'CREATE TABLE b (y)']);
});

test('splitter: keeps semicolons inside string literals', () => {
  const sql = "INSERT INTO settings VALUES ('a;b');\nINSERT INTO settings VALUES ('c');";
  assert.deepEqual(splitSqlStatements(sql), [
    "INSERT INTO settings VALUES ('a;b')",
    "INSERT INTO settings VALUES ('c')",
  ]);
});

test('splitter: handles doubled quotes (escaped) inside literals', () => {
  const statements = splitSqlStatements("INSERT INTO t VALUES ('it''s; fine');");
  assert.deepEqual(statements, ["INSERT INTO t VALUES ('it''s; fine')"]);
});

test('splitter: a semicolon inside a comment never splits a statement', () => {
  // Comments are deliberately preserved: stripping them risks corrupting SQL
  // (e.g. a trailing `--` swallowing the next line). What matters is that the
  // comment content never breaks a statement boundary.
  const sql = `
-- a leading comment with ; inside
CREATE TABLE a (x); -- trailing ; comment
/* block ; comment */
CREATE TABLE b (y);
`;
  const statements = splitSqlStatements(sql);
  assert.equal(statements.length, 2, 'the comment semicolons must not create extra statements');
  assert.match(statements[0], /CREATE TABLE a \(x\)$/u);
  assert.match(statements[1], /CREATE TABLE b \(y\)$/u);
  for (const statement of statements) assert.equal(hasExecutableContent(statement), true);
});

test('splitter: a comment-only fragment is not executed', () => {
  assert.equal(hasExecutableContent('-- nothing here'), false);
  assert.equal(hasExecutableContent('/* nothing */'), false);
  assert.equal(hasExecutableContent('SELECT 1'), true);
  assert.deepEqual(splitSqlStatements('-- only a comment\n'), []);
});

test('splitter: real migration files split into executable statements', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const { join } = await import('node:path');
  const directory = join(process.cwd(), 'migrations');
  for (const file of readdirSync(directory).filter((name) => name.endsWith('.sql'))) {
    const statements = splitSqlStatements(readFileSync(join(directory, file), 'utf8'));
    assert.ok(statements.length > 0, `${file} produced no statements`);
    for (const statement of statements) {
      assert.ok(hasExecutableContent(statement), `${file} produced a comment-only statement`);
      assert.doesNotMatch(statement.trim(), /;$/u, `${file} left a trailing semicolon on a statement`);
    }
  }
});

/* -------------------------------------------------------------------------- */
/* URL handling                                                               */
/* -------------------------------------------------------------------------- */

test('pipelineUrl: libsql:// becomes https + /v2/pipeline', () => {
  assert.equal(pipelineUrl('libsql://shop-acme.turso.io'), 'https://shop-acme.turso.io/v2/pipeline');
  assert.equal(pipelineUrl('https://shop-acme.turso.io/'), 'https://shop-acme.turso.io/v2/pipeline');
  assert.equal(pipelineUrl('http://127.0.0.1:8080'), 'http://127.0.0.1:8080/v2/pipeline');
  assert.equal(pipelineUrl('https://x.turso.io/v2/pipeline'), 'https://x.turso.io/v2/pipeline');
});

test('pipelineUrl: rejects a URL that is not a database endpoint', () => {
  assert.throws(() => pipelineUrl('postgres://nope'), TursoError);
  assert.throws(() => pipelineUrl(''), TursoError);
});

/* -------------------------------------------------------------------------- */
/* value encoding                                                             */
/* -------------------------------------------------------------------------- */

test('encodeValue: integers travel as decimal strings', () => {
  assert.deepEqual(encodeValue(42), { type: 'integer', value: '42' });
  assert.deepEqual(encodeValue(0), { type: 'integer', value: '0' });
  assert.deepEqual(encodeValue(-7), { type: 'integer', value: '-7' });
});

test('encodeValue: floats, text, null, booleans and blobs', () => {
  assert.deepEqual(encodeValue(1.5), { type: 'float', value: 1.5 });
  assert.deepEqual(encodeValue('abc'), { type: 'text', value: 'abc' });
  assert.deepEqual(encodeValue(null), { type: 'null' });
  assert.deepEqual(encodeValue(undefined), { type: 'null' });
  assert.deepEqual(encodeValue(true), { type: 'integer', value: '1' });
  assert.deepEqual(encodeValue(false), { type: 'integer', value: '0' });
  assert.deepEqual(encodeValue(new Uint8Array([1, 2, 3])), { type: 'blob', base64: 'AQID' });
});

test('encodeValue: an object is refused instead of being stringified', () => {
  assert.throws(() => encodeValue({ a: 1 }), TursoError);
});

test('decodeValue: integers come back as numbers, or BigInt when unsafe', () => {
  assert.equal(decodeValue({ type: 'integer', value: '42' }), 42);
  assert.equal(decodeValue({ type: 'integer', value: '9007199254740993' }), BigInt('9007199254740993'));
  assert.equal(decodeValue({ type: 'null' }), null);
  assert.equal(decodeValue({ type: 'text', value: 'x' }), 'x');
  assert.deepEqual(decodeValue({ type: 'blob', base64: 'AQID' }), new Uint8Array([1, 2, 3]));
});

/* -------------------------------------------------------------------------- */
/* adapter over a stub transport                                              */
/* -------------------------------------------------------------------------- */

interface Recorded {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

/** Build a stub fetch that returns `responses` in order and records requests. */
function stubFetch(responses: unknown[], recorded: Recorded[] = []) {
  let index = 0;
  const fetch = async (url: string, init: { method: string; headers: Record<string, string>; body: string }) => {
    recorded.push({ url, method: init.method, headers: init.headers, body: JSON.parse(init.body) });
    const payload = responses[Math.min(index, responses.length - 1)];
    index += 1;
    return { ok: true, status: 200, text: async () => JSON.stringify(payload) };
  };
  return { fetch, recorded };
}

const okExecute = (result: Record<string, unknown>) => ({
  baton: null,
  base_url: null,
  results: [
    { type: 'ok', response: { type: 'execute', result } },
    { type: 'ok', response: { type: 'close' } },
  ],
});

test('adapter: sends the exact pipeline body the protocol requires', async () => {
  const { fetch, recorded } = stubFetch([
    okExecute({ cols: [{ name: 'name', decltype: 'TEXT' }], rows: [[{ type: 'text', value: 'Turso' }]], affected_row_count: 0, last_insert_rowid: null }),
  ]);
  const db = new TursoDb({ url: 'libsql://shop.turso.io', authToken: 'token-123', fetch });

  const row = await db.prepare('SELECT * FROM users WHERE name = ?').bind('Turso').first<{ name: string }>();

  assert.equal(row?.name, 'Turso');
  assert.equal(recorded.length, 1);
  const request = recorded[0];
  assert.equal(request.url, 'https://shop.turso.io/v2/pipeline');
  assert.equal(request.method, 'POST');
  assert.equal(request.headers.authorization, 'Bearer token-123');
  assert.deepEqual(request.body, {
    baton: null,
    requests: [
      { type: 'execute', stmt: { sql: 'SELECT * FROM users WHERE name = ?', want_rows: true, args: [{ type: 'text', value: 'Turso' }] } },
      { type: 'close' },
    ],
  });
});

test('adapter: no args field is sent when nothing is bound', async () => {
  const { fetch, recorded } = stubFetch([okExecute({ cols: [], rows: [], affected_row_count: 1, last_insert_rowid: '5' })]);
  const db = new TursoDb({ url: 'https://shop.turso.io', authToken: 't', fetch });
  await db.prepare('DELETE FROM carts').run();
  const body = recorded[0].body as { requests: { stmt: Record<string, unknown> }[] };
  assert.equal('args' in body.requests[0].stmt, false);
});

test('adapter: first() returns null for an empty result set', async () => {
  const { fetch } = stubFetch([okExecute({ cols: [{ name: 'id' }], rows: [], affected_row_count: 0, last_insert_rowid: null })]);
  const db = new TursoDb({ url: 'https://shop.turso.io', authToken: 't', fetch });
  assert.equal(await db.prepare('SELECT id FROM products').first(), null);
});

test('adapter: run() reports changes and last_row_id', async () => {
  const { fetch } = stubFetch([okExecute({ cols: [], rows: [], affected_row_count: 3, last_insert_rowid: '17' })]);
  const db = new TursoDb({ url: 'https://shop.turso.io', authToken: 't', fetch });
  const result = await db.prepare('UPDATE products SET status = ?').bind('active').run();
  assert.equal(result.meta.changes, 3);
  assert.equal(result.meta.last_row_id, 17);
});

test('adapter: all() maps columns onto row objects', async () => {
  const { fetch } = stubFetch([
    okExecute({
      cols: [{ name: 'id' }, { name: 'price' }, { name: 'missing' }],
      rows: [
        [{ type: 'integer', value: '1' }, { type: 'integer', value: '19900' }, { type: 'null' }],
        [{ type: 'integer', value: '2' }, { type: 'integer', value: '0' }, { type: 'text', value: 'x' }],
      ],
      affected_row_count: 0,
      last_insert_rowid: null,
    }),
  ]);
  const db = new TursoDb({ url: 'https://shop.turso.io', authToken: 't', fetch });
  const rows = await db.prepare('SELECT id, price, missing FROM products').all<{ id: number; price: number; missing: unknown }>();
  assert.equal(rows.results.length, 2);
  assert.deepEqual(rows.results[0], { id: 1, price: 19900, missing: null });
  assert.deepEqual(rows.results[1], { id: 2, price: 0, missing: 'x' });
});

test('adapter: bind() is immutable, like D1', async () => {
  const { fetch, recorded } = stubFetch([okExecute({ cols: [], rows: [], affected_row_count: 1, last_insert_rowid: '1' })]);
  const db = new TursoDb({ url: 'https://shop.turso.io', authToken: 't', fetch });
  const base = db.prepare('SELECT ?');
  await base.bind('a').first();
  await base.bind('b').first();
  const bodies = recorded.map((entry) => (entry.body as { requests: { stmt?: { args?: unknown[] } }[] }).requests[0].stmt?.args);
  assert.deepEqual(bodies[0], [{ type: 'text', value: 'a' }]);
  assert.deepEqual(bodies[1], [{ type: 'text', value: 'b' }]);
});

test('adapter: batch() sends one atomic batch request and maps step results', async () => {
  const { fetch, recorded } = stubFetch([
    {
      baton: null,
      base_url: null,
      results: [
        {
          type: 'ok',
          response: {
            type: 'batch',
            result: {
              step_results: [
                { cols: [], rows: [], affected_row_count: 1, last_insert_rowid: '11' },
                { cols: [], rows: [], affected_row_count: 2, last_insert_rowid: null },
              ],
              step_errors: [null, null],
            },
          },
        },
        { type: 'ok', response: { type: 'close' } },
      ],
    },
  ]);
  const db = new TursoDb({ url: 'https://shop.turso.io', authToken: 't', fetch });

  const results = await db.batch([
    db.prepare('INSERT INTO a VALUES (1)'),
    db.prepare('UPDATE b SET x = 1'),
  ]);

  assert.equal(results.length, 2);
  assert.equal(results[0].meta.changes, 1);
  assert.equal(results[1].meta.changes, 2);

  const body = recorded[0].body as { requests: { type: string; batch?: { steps: unknown[] } }[] };
  assert.equal(body.requests[0].type, 'batch');
  assert.equal(body.requests[0].batch?.steps.length, 2, 'statements must travel as ONE batch request');
});

test('adapter: an empty batch performs no network call', async () => {
  const { fetch, recorded } = stubFetch([]);
  const db = new TursoDb({ url: 'https://shop.turso.io', authToken: 't', fetch });
  assert.deepEqual(await db.batch([]), []);
  assert.equal(recorded.length, 0);
});

test('adapter: a failed batch step surfaces as an error', async () => {
  const { fetch } = stubFetch([
    {
      baton: null,
      base_url: null,
      results: [
        {
          type: 'ok',
          response: {
            type: 'batch',
            result: {
              step_results: [null, null],
              step_errors: [{ message: 'UNIQUE constraint failed: products.sku', code: 'SQLITE_CONSTRAINT' }, null],
            },
          },
        },
        { type: 'ok', response: { type: 'close' } },
      ],
    },
  ]);
  const db = new TursoDb({ url: 'https://shop.turso.io', authToken: 't', fetch });
  await assert.rejects(
    () => db.batch([db.prepare('INSERT INTO products VALUES (1)'), db.prepare('INSERT INTO products VALUES (2)')]),
    (error: unknown) => error instanceof TursoError && /UNIQUE constraint/u.test(error.message),
  );
});

test('adapter: exec() uses the sequence request', async () => {
  const { fetch, recorded } = stubFetch([
    { baton: null, base_url: null, results: [{ type: 'ok', response: { type: 'sequence' } }, { type: 'ok', response: { type: 'close' } }] },
  ]);
  const db = new TursoDb({ url: 'https://shop.turso.io', authToken: 't', fetch });
  await db.exec('CREATE TABLE t (x)');
  const body = recorded[0].body as { requests: { type: string; sql?: string }[] };
  assert.equal(body.requests[0].type, 'sequence');
  assert.equal(body.requests[0].sql, 'CREATE TABLE t (x)');
});

test('adapter: a pipeline error is raised, and the token never appears in the message', async () => {
  const { fetch } = stubFetch([
    {
      baton: null,
      base_url: null,
      results: [{ type: 'error', error: { message: 'no such table: nope', code: 'SQLITE_ERROR' } }],
    },
  ]);
  const db = new TursoDb({ url: 'https://shop.turso.io', authToken: 'super-secret-token', fetch });
  await assert.rejects(
    () => db.prepare('SELECT * FROM nope').first(),
    (error: unknown) => {
      assert.ok(error instanceof TursoError);
      assert.match(error.message, /no such table/u);
      assert.doesNotMatch(error.message, /super-secret-token/u);
      return true;
    },
  );
});

test('adapter: an HTTP failure is reported without leaking the body', async () => {
  const fetch = async () => ({ ok: false, status: 401, text: async () => 'unauthorized: token super-secret-token' });
  const db = new TursoDb({ url: 'https://shop.turso.io', authToken: 'super-secret-token', fetch });
  await assert.rejects(
    () => db.prepare('SELECT 1').first(),
    (error: unknown) => {
      assert.ok(error instanceof TursoError);
      assert.match(error.message, /401/u);
      assert.doesNotMatch(error.message, /super-secret-token/u);
      return true;
    },
  );
});

test('adapter: a transport failure becomes a clear TursoError', async () => {
  const fetch = async () => { throw new Error('ECONNRESET'); };
  const db = new TursoDb({ url: 'https://shop.turso.io', authToken: 't', fetch });
  await assert.rejects(
    () => db.prepare('SELECT 1').first(),
    (error: unknown) => error instanceof TursoError && /Could not reach the database/u.test(error.message),
  );
});

test('adapter: a non-JSON response is rejected', async () => {
  const fetch = async () => ({ ok: true, status: 200, text: async () => '<html>gateway</html>' });
  const db = new TursoDb({ url: 'https://shop.turso.io', authToken: 't', fetch });
  await assert.rejects(() => db.prepare('SELECT 1').first(), TursoError);
});

test('adapter: a batch of statements from another handle is refused', async () => {
  const { fetch } = stubFetch([]);
  const db = new TursoDb({ url: 'https://shop.turso.io', authToken: 't', fetch });
  const foreign = { bind: () => foreign, first: async () => null, all: async () => ({ results: [], meta: { changes: 0, last_row_id: 0 } }), run: async () => ({ results: [], meta: { changes: 0, last_row_id: 0 } }) };
  await assert.rejects(() => db.batch([foreign as never]), TursoError);
});

/* -------------------------------------------------------------------------- */
/* FTS5 probe                                                                 */
/* -------------------------------------------------------------------------- */

test('probeFts5: reports support when create/insert/match all succeed', async () => {
  const { fetch, recorded } = stubFetch([
    { baton: null, base_url: null, results: [{ type: 'ok', response: { type: 'sequence' } }, { type: 'ok', response: { type: 'close' } }] },
    { baton: null, base_url: null, results: [{ type: 'ok', response: { type: 'sequence' } }, { type: 'ok', response: { type: 'close' } }] },
    okExecute({ cols: [{ name: 'body' }], rows: [[{ type: 'text', value: 'maharani mart probe' }]], affected_row_count: 0, last_insert_rowid: null }),
    { baton: null, base_url: null, results: [{ type: 'ok', response: { type: 'sequence' } }, { type: 'ok', response: { type: 'close' } }] },
  ]);
  const result = await TursoDb.probeFts5({ url: 'https://shop.turso.io', authToken: 't', fetch });
  assert.equal(result.supported, true);
  assert.match(result.reason, /FTS5 available/u);
  // The probe must clean up after itself.
  const last = recorded.at(-1)?.body as { requests: { sql?: string }[] };
  assert.match(last.requests[0].sql ?? '', /DROP TABLE/u);
});

test('probeFts5: reports unsupported, with the reason, when FTS5 is missing', async () => {
  const { fetch } = stubFetch([
    {
      baton: null,
      base_url: null,
      results: [{ type: 'error', error: { message: 'no such module: fts5', code: 'SQLITE_ERROR' } }],
    },
  ]);
  const result = await TursoDb.probeFts5({ url: 'https://shop.turso.io', authToken: 't', fetch });
  assert.equal(result.supported, false);
  assert.match(result.reason, /no such module: fts5/u);
});

/* -------------------------------------------------------------------------- */
/* parity with local SQLite                                                   */
/* -------------------------------------------------------------------------- */

test('parity: the same Db operations behave identically on SQLite and Turso', async () => {
  const { SqliteDb } = await import('../packages/sqlite/src/sqlite-db.ts');
  const sqlite = SqliteDb.migrated(new URL('../migrations/', import.meta.url).pathname);
  sqlite.exec('CREATE TABLE parity (id INTEGER PRIMARY KEY, amount INTEGER, label TEXT)');

  // Local
  const localBatch = await sqlite.batch([
    sqlite.prepare('INSERT INTO parity (amount, label) VALUES (?, ?)').bind(19900, 'rice'),
    sqlite.prepare('INSERT INTO parity (amount, label) VALUES (?, ?)').bind(450, 'salt'),
  ]);
  const localRows = await sqlite.prepare('SELECT amount, label FROM parity ORDER BY id').all<{ amount: number; label: string }>();

  // Turso, with a stub that replays what SQLite just produced.
  const { fetch } = stubFetch([
    {
      baton: null,
      base_url: null,
      results: [
        {
          type: 'ok',
          response: {
            type: 'batch',
            result: {
              step_results: localBatch.map((result) => ({
                cols: [], rows: [], affected_row_count: result.meta.changes, last_insert_rowid: String(result.meta.last_row_id),
              })),
              step_errors: [null, null],
            },
          },
        },
        { type: 'ok', response: { type: 'close' } },
      ],
    },
    okExecute({
      cols: [{ name: 'amount' }, { name: 'label' }],
      rows: localRows.results.map((row) => [
        { type: 'integer', value: String(row.amount) },
        { type: 'text', value: row.label },
      ]),
      affected_row_count: 0,
      last_insert_rowid: null,
    }),
  ]);
  const turso = new TursoDb({ url: 'https://shop.turso.io', authToken: 't', fetch });
  await turso.batch([
    turso.prepare('INSERT INTO parity (amount, label) VALUES (?, ?)').bind(19900, 'rice'),
    turso.prepare('INSERT INTO parity (amount, label) VALUES (?, ?)').bind(450, 'salt'),
  ]);
  const tursoRows = await turso.prepare('SELECT amount, label FROM parity ORDER BY id').all<{ amount: number; label: string }>();

  assert.deepEqual(tursoRows.results, localRows.results);
  assert.equal(localRows.results[0].amount, 19900, 'paise must survive the round trip exactly');
  sqlite.close();
});
