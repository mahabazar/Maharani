# Phase 1 — Portable database layer, Turso adapter, API mounted in Next.js

**Status:** complete, local only. Nothing deployed, no database contacted, no
Cloudflare resource touched.
**Branch:** `arena/37a663df-maharani`
**Gate:** typecheck, worker:typecheck, typecheck:tests, lint, **102/102 tests**, production build, `check:prod` 19/19.

---

## 1. What Phase 1 set out to do (approved scope)

1. Portable `Db` interface.
2. Turso adapter.
3. FTS5 capability probe.
4. Mount the API inside Next.js.
5. Update local tests and type checks.

Out of scope and **not done**: production migrations, Cloudflare deletion, data
changes, paid plans, deployment, and unmotivated `package.json` changes.

---

## 2. Design decision: one interface, three implementations

`packages/shared/src/db.ts` declares the shape the app already codes against:

```ts
interface Db {
  prepare(sql: string): DbStatement;   // bind → first | all | run
  batch(statements: DbStatement[]): Promise<DbResult[]>;
  exec(sql: string): Promise<number>;
}
```

This is deliberately the same shape as the D1 binding, which is why the port cost
almost nothing:

| Backend | File | Used by |
|---|---|---|
| Turso (libSQL over HTTP) | `packages/shared/src/turso-db.ts` | production on Vercel |
| SQLite (`node:sqlite`) | `packages/sqlite/src/sqlite-db.ts` | `next dev` and all tests |
| D1 binding | — | still satisfies `Db` structurally; kept as rollback |

**Zero query rewrites.** All 21 files in `apps/api` keep their
`env.DB.prepare(...).bind(...).first(...)` code. The only signature change in the
whole codebase was `Env.DB: D1Database` → `Env.DB: Db`.

No interactive transactions are declared, on purpose: libSQL over HTTP cannot
hold one open across requests, and the existing code already never does it —
atomicity comes from `batch()`, which is a real transaction on every backend.

### Why hand-written instead of `@libsql/client`

Phase 1 may not add dependencies without approval, and the project has no
runtime deps beyond next/react. So the adapter speaks libSQL's documented HTTP
v2 ("Hrana over HTTP") protocol directly:

- `POST /v2/pipeline` with `{baton: null, requests: [...]}`
- `execute` for single statements, `batch` for atomic multi-statement writes,
  `sequence` for scripts
- integers travel as decimal **strings** (JSON cannot hold all 64 bits), null as
  `{type:"null"}`, blobs as base64
- `affected_row_count` and `last_insert_rowid` map onto `meta.changes` /
  `meta.last_row_id`, which two call sites in the existing code read

The wire format is pinned by tests using a stub transport, so a protocol mistake
fails a test rather than production.

---

## 3. Bugs the tests caught (and this is the point of writing them)

| # | Bug | Consequence if shipped | Fixed |
|---|---|---|---|
| 1 | `first()` sent `want_rows: false` | **Every lookup in the app would have returned null** — logins, product pages, order lookups. Silent, not an error. | `want_rows: true` |
| 2 | `node:sqlite` returns null-prototype rows; Turso returns plain objects | `assert.deepEqual` and anything using `hasOwnProperty`/spread behave differently between dev and prod | rows normalised in the SQLite adapter |
| 3 | Splitting migrations naively on `;` | Migrations contain `;` inside string literals and comments — schema would be corrupt | quote/comment-aware splitter, verified against the real migration files |

Bug 1 is the significant one: it would have compiled, passed type checks, and
failed at runtime on the very first request.

---

## 4. Files changed

### New — production code
| File | Purpose |
|---|---|
| `packages/shared/src/db.ts` | the portable `Db` / `DbStatement` / `DbResult` contract |
| `packages/shared/src/sql.ts` | quote- and comment-aware SQL script splitter |
| `packages/shared/src/turso-db.ts` | Turso adapter + `probeFts5()` |
| `packages/shared/src/api-app.ts` | runtime-neutral `ApiHandler` shape |
| `packages/sqlite/src/sqlite-db.ts` | SQLite adapter (production: backs `next dev`) |
| `apps/web/lib/api-runtime.ts` | in-process dispatch, `getEnv()`, one cached `Db` per process |
| `apps/web/lib/local-db.ts` | dev-only `.data/local.sqlite`, auto-migrated, lazily loaded |
| `scripts/probe-fts5.mjs` | FTS5 probe CLI (user supplies URL + token) |

### New — tests
| File | Tests | Covers |
|---|---|---|
| `tests/portable-db.test.ts` | 30 | splitter against real migrations, wire format, value encoding, batches, error safety (token never leaked), FTS5 probe, SQLite↔Turso parity |
| `tests/nested-mount.test.ts` | 7 | env assembly, singleton DB, **full COD purchase end-to-end through the mounted handler**, CSRF rejection |

### Modified
| File | Change |
|---|---|
| `apps/api/src/types.ts` | `DB: Db`; `R2Bucket` → structural `MediaBucket` (no Workers types needed) |
| `apps/api/src/index.ts` | `satisfies ApiHandler<Env>` instead of `satisfies ExportedHandler<Env>` |
| `apps/api/src/lib/cart.ts`, `lib/orders.ts` | `D1PreparedStatement[]` → `DbStatement[]` (3 + 1 sites) |
| `apps/web/app/api/[...path]/route.ts` | now calls the handler in-process; no network hop |
| `apps/web/lib/api.ts` | imports from `api-runtime`; `resolveApi` re-export kept |
| `apps/web/app/admin/layout.tsx`, 2 export routes | import path updated |
| `apps/web/next.config.ts` | localhost rewrite removed; production origin must be https |
| `apps/web/tsconfig.json` | `allowImportingTsExtensions` (needed for `.ts` imports from a nested app) |
| `packages/shared/src/validate.ts` | `Built<T>` made a symmetric union so `if (!r.ok) return fail(r.issues)` type-checks under both strict and non-strict tsconfigs |
| `tests/support/sqlite-d1.ts` | thin re-export of the production adapter |
| `.gitignore` | `.data/` |
| `package.json` | **one line**: the `test` script lists the two new test files |

### Deleted
| File | Why |
|---|---|
| `apps/web/lib/api-origin.ts` | its only job (service binding vs URL) no longer exists; deleted rather than left as dead code |

---

## 5. The FTS5 probe — how to run it

I cannot reach Turso from here, so the probe is a tool you run with your own
credentials. It writes nothing permanent (the table lives in `temp` and is
dropped explicitly) and never prints the token.

```bash
TURSO_DATABASE_URL='libsql://…' TURSO_AUTH_TOKEN='…' \
  node --experimental-strip-types scripts/probe-fts5.mjs
```

| Exit | Meaning | Action |
|---|---|---|
| 0 | FTS5 available | keep `product_search` exactly as written |
| 1 | FTS5 unavailable | use the indexed `LIKE` fallback (plan §2.4); I report figures |
| 2 | bad URL/token/network | fix and re-run |

**Note:** this script requires a Turso database to exist and works entirely offline
from your side. It is the one Phase-1 item I could not execute myself, and I am
flagging that rather than claiming it passed.

---

## 6. Verification actually performed

| Check | Result |
|---|---|
| `npm run typecheck` | pass |
| `npm run worker:typecheck` | pass |
| `npm run typecheck:tests` | pass |
| `npm run lint` | pass, 0 warnings |
| `npm test` | **102/102** (65 existing + 30 portable-db + 7 nested-mount) |
| `npm run build` | pass, no warnings initially present (Turbopack over-tracing fixed) |
| `npm run check:prod` | 19/19 (Cloudflare checks still pass — nothing broken) |
| `next dev` + HTTP | `/api/health` 200, `/api/categories` 200, `/api/store/info` 200, `/` 200, `/login` 200 |
| Local DB created by `next dev` | **30 tables, 33 indexes, FTS5 present** — i.e. all three migrations applied through the shared splitter |
| Real registration over HTTP | 201, session cookie issued |
| Cross-origin POST | **403** (CSRF guard intact) |
| Same-origin POST | 201 |

The 30-table/33-index result matters: it proves the splitter the Turso adapter
uses can build the entire real schema, not a toy one.

---

## 7. Remaining risks

| Risk | Severity | Notes / mitigation |
|---|---|---|
| **The adapter has never talked to a real Turso database** | **High** | Verified only against a spec-accurate stub. Everything was cross-checked against the published libSQL HTTP v2 and Hrana specs, but the first real connection may still surprise us (auth header, `barge`, proxy behaviour). Mitigation: the FTS5 probe is the first real call — run it before Phase 2. |
| `baton`/stream reuse not implemented | Low | Each request opens and closes its own stream (`{type:'close'}`). Correct, but one extra round-trip's worth of overhead per request. Worth revisiting for latency, not correctness. |
| No connection pooling / retry | Low | Vercel reuses warm instances; the client is a plain fetch. A transient 5xx surfaces as `TursoError`. Acceptable for now; revisit if it shows up in practice. |
| Row-write cost of rate limiting | Medium | `auth_attempts` writes on every login attempt. Fine at 10M writes/month, but must be watched (§9 of the plan). |
| `apps/web` still builds with `strict: false` | Medium | Inherited, not introduced. It already hid a real type error behind a `satisfies` annotation. Recommend flipping it on in a later phase, separately, because it will surface unrelated issues. |
| `MEDIA` still structurally an R2 bucket | Low | Phase 3 replaces it with the Cloudinary driver. Media routes still report `media_unconfigured`, unchanged behaviour. |
| Cloudflare code paths still present | Low | Intentional: `wrangler.toml`, `wrangler.jsonc`, `open-next.config.ts` and the D1 scripts stay until Phase 4, so the current deployment remains a working rollback. |
| Design unchanged | — | Phase 6. As agreed, our own orange/navy system, not the login-gated reference. |

---

## 8. What Phase 1 deliberately did NOT do

- No Turso database created; no `TURSO_*` values requested or stored.
- No migration script written yet (`scripts/turso-migrate.mjs` is Phase 2 work;
  the splitter it will use is done and tested).
- No Cloudflare file or resource deleted. D1 `maharani` and the Workers are
  untouched and still deployed as the rollback.
- No `wrangler` / `@opennextjs/cloudflare` removal — that is Phase 4, so the
  current Cloudflare state stays reproducible.
- No deployment, no paid plan, no card.
