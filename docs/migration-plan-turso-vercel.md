# Maharani Mart — Migration Plan: Cloudflare → Vercel + Turso + Cloudinary

**Status:** DRAFT FOR APPROVAL. Documentation only.
**Date:** 2026-12-07
**Branch:** `arena/37a663df-maharani` at `740bd34`

> **Nothing in this document has been executed.** No code, `package.json`, schema,
> migration, deployment, Cloudflare resource, or live account has been touched.
> The existing D1 database `maharani` and the Worker `maharani` stay exactly as
> they are throughout the whole plan.

---

## 0. Decisions recorded from the approval round

| Topic | Decision |
|---|---|
| Visual reference | **Own design.** The reference catalogue is login-gated, so it cannot be studied; we continue with the project's existing orange/navy system and treat the reference as inspiration only. No invented copying. |
| Database | **Turso = single source of truth for all business data.** **Neon = object storage only** (images), where Turso stores just the public ID / key. No duplication of any business record. |
| Images | **Cloudinary Free.** No card, no paid plan, auto-optimisation, CDN delivery, public IDs + URLs stored in the database, folder-per-type, usage monitoring with warnings, no deletion without confirmation. |
| Hosting | **Vercel Hobby, development and testing only.** No card, no Pro. Hobby's non-commercial restriction is documented (§10) and Maharani Mart **must not launch commercially on Hobby**. Before launch: stop, compare Pro vs alternatives, get explicit approval. |
| This round | Documentation only. No code, no `package.json`, no DB changes, no deploy. Wait for approval. |

---

## 1. Existing architecture (Cloudflare D1) — what we actually have

### 1.1 Runtime shape today

```
Browser
  │  same-origin /api/*
  ▼
maharani-web  (Worker, OpenNext)  ──service binding──▶  maharani  (API Worker)
                                                              │
                                                              ├── env.DB   = D1 "maharani"
                                                              └── env.MEDIA = R2 bucket
```

Two Workers, no public API URL, cookies first-party through an in-app proxy
(`apps/web/app/api/[...path]/route.ts` → `lib/api-origin.ts`).

### 1.2 Code inventory (measured, not estimated)

| Area | Files | Lines |
|---|---|---|
| `apps/api/src` | 21 | ~6,900 |
| `apps/web` (app + components + lib) | 76 | ~9,000 |
| `packages/shared` | 3 | ~400 |
| `scripts` | 8 | ~700 |
| `tests` | 5 + 2 support | ~650 |
| **Total** | | **16,939** |

Tests: **65/65 passing.** Production-config checks: **19/19 passing.**
No demo/seed data exists in any migration — the presence of zero `INSERT INTO`
statements in `migrations/` is verified.

### 1.3 Database schema — 24 tables

From `migrations/0001_initial_schema.sql`, `0002_auth_sessions.sql`,
`0003_catalog_storefront.sql`:

**Identity & access**
`users`, `admin_users` (`role CHECK IN ('admin','manager')`), `customers`,
`sessions` (token hash only, never the raw token), `auth_attempts`
(rate-limit windows), `password_reset_requests`

**Catalogue**
`categories` (self-referencing `parent_id` for subcategories), `brands`,
`products` (piece / box / carton pricing in integer paise, `minimum_quantity`,
`pack_size`, `unit_label`, `is_featured`), `product_images`, `catalog_media`,
`inventory`, `inventory_movements`, `offers` (percentage / fixed, `rules_json`,
`carton_only`)

**Commerce**
`carts`, `cart_items` (`purchase_mode CHECK IN ('piece','box','carton')`),
`orders`, `order_items`, `order_status_events`, `addresses`

**Operations**
`pincodes` (Gaya delivery areas + min order + delivery fee), `banners`,
`settings`, `audit_logs`

**Search**
`product_search` — a **SQLite FTS5 virtual table** with
`tokenize = 'unicode61 remove_diacritics 2'`

**33 indexes** across the three migrations (21 currently live — see §1.6).

### 1.4 SQL features actually used (measured by grep, so the port scope is a fact)

| Feature | Occurrences | Port risk |
|---|---|---|
| `prepare` / `bind` | 175 / 158 | none — identical in libSQL |
| `batch` | 13 | none — libSQL supports `batch` |
| `exec` | 22 | none |
| `run` / `all` / `first<T>()` | 45 / 4 / 59 | none |
| `ON CONFLICT` upsert | 7 | none — SQLite syntax, supported |
| FTS5 virtual table | 1 table | **check** — see §2.4 |
| `DATETIME()` / `strftime` / `AUTOINCREMENT` / `json_extract` | **0** | none — no SQLite-version-specific calls |
| Interactive `BEGIN`/`COMMIT` | 0 | none — everything already uses `batch()` |

Zero vendor-specific SQL. This is the single biggest reason the port is cheap.

### 1.5 Cloudflare couplings that must be removed (complete list)

| File | Coupling |
|---|---|
| `apps/api/src/types.ts` | `DB: D1Database`, `MEDIA?: R2Bucket` |
| `apps/api/src/routes/media.ts` | `bucket.get`, `httpEtag`, conditional GET |
| `apps/api/src/routes/media-admin.ts` | `bucket.put`, `bucket.delete` |
| `apps/api/wrangler.toml` | Worker + D1 + R2 config |
| `apps/web/wrangler.jsonc` | Worker + assets + service binding |
| `apps/web/open-next.config.ts` | OpenNext adapter |
| `apps/web/lib/api-origin.ts` | `getCloudflareContext()`, service binding, 127.0.0.1 fallback |
| `apps/web/app/api/[...path]/route.ts` | the binding-based proxy (becomes a thin passthrough or disappears) |
| `scripts/deploy-web.mjs` | OpenNext + wrangler deploy |
| `scripts/verify-production-config.mjs` | asserts the Cloudflare topology |
| `scripts/d1-*.mjs` (4 files) | D1 schema/baseline tooling |
| `apps/web/.open-next/`, `.wrangler/` | build output (git-ignored) |
| `package.json` | `wrangler`, `@opennextjs/cloudflare`, `@cloudflare/workers-types`, and the `cf:*` / `db:*` / `worker:*` scripts |

Note `apps/web/lib/api.ts` calls `apiFetch` in exactly **2 places** and the admin
layout + 2 export routes use it too — all of them keep working unchanged if the
adapter keeps that function's contract.

### 1.6 Schema-drift warning inherited from the previous phase

The live D1 database `maharani` has **21 of 33 indexes**: it matches
`0001 ∪ 0002` exactly, and **migration `0003` was never applied**. Migration
`0003` is purely additive (no `DROP`). This matters only if we ever copy live
data — see §7.3. It does **not** affect a fresh Turso database built from all
three migration files.

---

## 2. Safe migration strategy to Turso

### 2.1 Guiding principles

1. **No rewrite.** The domain code stays; only the storage driver under it changes.
2. **No Big Bang.** Turso is built and validated *alongside* D1, while D1 remains
   untouched and readable. Nothing is deleted from Cloudflare.
3. **No data loss window.** The current live D1 contains **no real customer data**
   (the schema was never fully applied and the store has not launched), so there
   is no production cutover risk. If that changes before Phase 1 starts, stop.

### 2.2 Where the schema comes from

Both target databases are created from **the same three files we already have**,
unmodified:

```
migrations/0001_initial_schema.sql
migrations/0002_auth_sessions.sql
migrations/0003_catalog_storefront.sql
```

No new migrations are written. No existing migration is edited. This keeps a
single definition of truth and means the D1 and Turso schemas are provably
identical (§7.2 verification).

### 2.3 Applying them

Applied by a **new, idempotent, offline-capable script** (`scripts/turso-migrate.mjs`,
written in Phase 1, not now) that:

- reads the files in lexical order;
- executes each in a transaction;
- records applied filenames in a `_migrations` ledger table it creates itself;
- **refuses to run** if a file's checksum differs from what the ledger recorded;
- supports `--local` (a throwaway SQLite file) so the whole path is testable
  without any network or credentials.

This is deliberately *not* Cloudflare's `d1_migrations` mechanism and does not
touch it.

### 2.4 The one real technical risk: FTS5

`0003` creates `product_search USING fts5(...)`. Two possible behaviours on
Turso Cloud:

| Case | Action |
|---|---|
| FTS5 **is** available (Turso docs list FTS5 as a built-in always-on extension, inherited from libSQL) | keep `product_search` exactly as-is; verify with a real query in Phase 1 |
| FTS5 is **not** available | the migration fails cleanly and we do **not** hack around it. Fallback: keep `product_search` for local SQLite, and search on Turso with an indexed query over `products.name` + `brands.name` + `categories.name`. At 2,000 products a `LIKE '%term%'` over an indexed, cached table is entirely adequate, and it is what the admin/suggest endpoints already tolerate. |

The verification is a **single test that runs before any other Phase 1 work**:
create the table, insert one row, `MATCH` one term. If it passes, zero code
changes. This is the only part of the port I cannot predict from reading code,
and I am not going to paper over it.

---

## 3. Portable database layer + Turso adapter

### 3.1 Design: one narrow interface, implemented twice

```ts
// packages/shared/src/db.ts  (new, tiny, no dependencies)
export interface DbStatement {
  bind(...values: unknown[]): DbStatement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number; last_row_id: number } }>;
}

export interface Db {
  prepare(sql: string): DbStatement;
  batch(statements: DbStatement[]): Promise<unknown[]>;
  exec(sql: string): Promise<unknown>;
}
```

This is **the existing `D1Database` shape**, which is why adoption costs almost
nothing:

- `apps/api/src/types.ts` changes `DB: D1Database` → `DB: Db`.
- All 21 API files keep their `env.DB.prepare(...).bind(...).first()` code
  **byte-for-byte identical**.
- Three implementations satisfy it:
  1. `TursoDb` — production, over `@libsql/client` (HTTP, works in Node runtimes);
  2. `D1Database` — still satisfies it structurally, so the Cloudflare path is
     not destroyed and can be kept behind a flag if you ever want it back;
  3. the existing `tests/support/sqlite-d1.ts` — the tests keep running against
     real SQLite with the real migrations, which is why the suite stays meaningful.

### 3.2 Why the tests barely change

`tests/support/sqlite-d1.ts` already implements the D1 surface over
`node:sqlite` using `SAVEPOINT` for atomic batches. It simply gets renamed to
`SqliteDb` and typed as `Db`. The 65 tests then exercise the *same* interface
that Turso implements — so a passing suite is real evidence about Turso's
contract, not just about SQLite's.

### 3.3 Connection handling on serverless

- One `@libsql/client` instance per Node process, created lazily from
  `TURSO_DATABASE_URL` + `TURSO_AUTH_TOKEN`, reused across invocations.
- No `BEGIN`/`COMMIT` across requests (libSQL over HTTP cannot hold one open).
  The codebase already never does this — it uses `batch()`.
- `TursoDb.batch()` maps to libSQL's `client.batch(..., 'write')`, which is a
  real transaction. This preserves the atomicity that the order-placement path
  depends on.

---

## 4. Neon: decision and separated responsibilities

**Neon holds no business data.** Not products, not orders, not customers, not
sessions. Its only role is byte storage for media.

| Data | Single owner | Stored where |
|---|---|---|
| Products, categories, brands, offers, orders, customers, inventory, settings, audit | **Turso** | row |
| Media **metadata** (id, cloudinary public_id, secure_url, content_type, byte_size, alt_text, sort_order) | **Turso** | `product_images` / `catalog_media` rows |
| Media **bytes** | **Cloudinary** (serving + transforms) / **Neon Object Storage** (originals) | object store |

Why this is not duplication: a database row records *a pointer*, not a second
copy of the image. There is exactly one place that answers "what images does
product X have" (Turso), and exactly one place that holds the pixels.

### 4.1 Recommended split, and why Cloudinary leads

At ~2,000 products × ~3 images ≈ 6,000 images:

- Cloudinary's Free plan is **25 credits/month, no card**, where 1 credit =
  1 GB storage **or** 1 GB CDN bandwidth **or** 1,000 transformations, metered
  on a **rolling 30-day window**. 25 credits would therefore be consumed by a
  combination such as 6 GB storage + 12 GB bandwidth + 7,000 transformations.
- Neon Object Storage is 5 GB free, but has **no CDN and a single region**, and
  its egress draws from the same **5 GB/month** that the database shares. Serving
  ~6,000 images without a CDN would exhaust that quickly.

**Therefore:** Cloudinary is the delivery and optimisation path (CDN, `f_auto`,
`q_auto`, responsive widths). Neon Object Storage keeps the untouched originals,
so the catalogue is not locked to one vendor and images can be re-delivered if
we ever migrate. If 25 credits proves too tight, the first lever is to **stop
storing originals in Neon** (not a paid plan), which frees the Cloudinary budget
for bandwidth.

### 4.2 Schema impact (proposed, needs approval before any migration is written)

`product_images` and `catalog_media` currently require `object_key`,
`content_type`, `byte_size` — all sensible for R2. For Cloudinary we need the
public ID and delivery URL. Two options:

| Option | Change | Notes |
|---|---|---|
| **A (recommended)** | additive `0004_cloudinary_media.sql`: `ALTER TABLE ... ADD COLUMN public_id TEXT`, `ADD COLUMN secure_url TEXT`, `ADD COLUMN width INTEGER`, `ADD COLUMN height INTEGER`, `ADD COLUMN format TEXT` | purely additive, matches the existing style, keeps `object_key` as the canonical key (it *becomes* the public ID). No data loss, no rewrite. |
| B | rename `object_key` → `public_id` | cleaner naming, but rewrites a column referenced by `media.ts`, `media-admin.ts`, and the media tests. Higher risk for zero functional gain. |

Recommended: **A**, with `object_key` holding the Cloudinary public ID, plus
`secure_url` cached so the storefront never has to build URLs in the client.

### 4.3 Cloudinary requirements, mapped to implementation

| Your requirement | How it lands |
|---|---|
| No card, no paid plan | Free plan only; no billing fields, no card anywhere in config. |
| Auto-optimisation | `f_auto,q_auto` + `dpr_auto` in every delivery URL; no other transforms unless needed. |
| CDN delivery | Cloudinary's CDN URL is what the storefront renders. |
| Store IDs + URLs in the DB | `public_id` + `secure_url` columns (§4.2). |
| Separate folders | `maharani/products/`, `maharani/categories/`, `maharani/brands/`, `maharani/banners/`. |
| Monitor usage + warn | A read-only admin panel card that shows credit usage from the Cloudinary Admin API and turns amber at **70%** and red at **90%**. Needs no paid feature. |
| Never delete without confirmation | Deletion requires an explicit typed `DELETE` confirmation in the admin UI **and** writes an `audit_logs` row; the API refuses destructive calls without the confirmation token. Existing 5-images-per-product / 2 MB / signature-sniffing validation is kept. |

### 4.4 Upload path

Browser → our own admin API (auth + CSRF + role check + signature sniffing) →
Cloudinary signed upload with a server-generated public ID → response stored in
Turso. **The API secret never reaches the browser**, and unsigned client-side
uploads are not used.

---

## 5. Mounting the API inside Next.js on Vercel

### 5.1 Target shape

```
Browser
  │  same-origin /api/*
  ▼
Next.js route handler  app/api/[...path]/route.ts   (Node runtime)
  │  in-process call → the existing Worker fetch handler
  ▼
apps/api/src/index.ts  { fetch(request, env).  env.DB = TursoDb, env.MEDIA = storage driver
```

The existing `export default { fetch(request, env) }` handler is reused as-is.
It is already a pure `Request → Response` function with an `env` object; on
Vercel `env` is built from `process.env` instead of a Worker binding. **No
routing logic, validation, pricing, or SQL is rewritten.**

The proxy stops being a network hop and becomes a function call, which also
removes a whole class of bugs (cookie rewriting, hop-by-hop headers, Origin
re-injection).

### 5.2 Why keep the `/api/*` path

The storefront already calls relative `/api/...` URLs and relies on
same-origin cookies (`HttpOnly`, `SameSite=Lax`). Keeping the path preserves
the entire CSRF model and every existing fetch call.

### 5.3 Changes required in the web tier

| File | Change |
|---|---|
| `app/api/[...path]/route.ts` | becomes the mount point (§5.1) |
| `lib/api-origin.ts` | deleted; its one job (binding vs URL) no longer exists |
| `lib/api.ts`, `app/admin/layout.tsx`, 2 export routes | switch `apiFetch` to calling the handler directly |
| `next.config.ts` | drop the 127.0.0.1 rewrite; keep all security headers |
| `app/api/*` runtime | pinned to `nodejs` (already true) |

---

## 6. Cloudflare removal plan

Removal happens in Phase 1 **as one reviewable commit**, and is reversible
because nothing is deleted on Cloudflare's side.

| Step | Action | Reversible? |
|---|---|---|
| 1 | New `Db` interface + `TursoDb` + tests green | yes |
| 2 | Mount API in Next.js; new code path proven locally | yes |
| 3 | Storage driver: local disk (dev) + Cloudinary (prod); R2 code paths become one implementation of the driver | yes |
| 4 | Delete `wrangler.toml`, `wrangler.jsonc`, `open-next.config.ts`, `lib/api-origin.ts`, `deploy-web.mjs`, `verify-production-config.mjs`, `scripts/d1-*.mjs`, the old proxy internals | **git revert** |
| 5 | Remove `wrangler`, `@opennextjs/cloudflare`, `@cloudflare/workers-types` from `package.json`; delete the `cf:*`, `db:local`, `db:snapshot:*`, `db:reconcile`, `db:baseline`, `db:compare-live`, `worker:dev`, `worker:typecheck` scripts | **git revert** |
| 6 | Rewrite `docs/cloudflare-deploy.md` → `docs/vercel-deploy.md`; mark the Cloudflare docs historical | yes |

**What is NOT done, ever, in this plan:**
- no `wrangler delete`, no `d1 delete`, no `r2 bucket delete`;
- no deletion of the Worker `maharani` or the Worker `maharani-web`;
- no deletion of D1 `maharani` (`b8ed8b97-c38d-4cce-be8a-710445fbda73`);
- no change to any Cloudflare dashboard, token, or plan.

Cloudflare becomes a dormant, read-only archive we can delete later **only on
your explicit instruction**. The DataGrip/timeline of the previous phase stays
intact.

---

## 7. Data backup, validation and rollback

### 7.1 Backups

| When | What | Where |
|---|---|---|
| Before Phase 1 | Export D1 schema + (empty) data via existing `scripts/d1-schema-snapshot.mjs` into `.recon/` (git-ignored) | local only |
| Before any live data exists | Not applicable — no customer data has ever been created | — |
| Ongoing | Turso Free gives **1-day point-in-time restore**; a nightly logical dump script (`scripts/turso-backup.mjs`, Phase 1) writes `VACUUM INTO`-style SQL to a git-ignored folder | local + optional Neon bucket |

The 1-day restore window is a **real limitation of the ₹0 plan** and is called
out in §9 rather than glossed over. A `turso db dump` run on a schedule into
Neon Object Storage is the mitigation, and it costs nothing.

### 7.2 Migration validation (must all pass before the Cloudflare code is deleted)

1. **Schema equality.** Apply the three migrations to a throwaway SQLite file and
   to Turso; compare `sqlite_master` (tables, columns, indexes, `CHECK`
   constraints) and require an exact match — the same technique already used by
   `scripts/compare-live-schema.mjs`, which proved itself this week.
2. **Row-count parity** on any table that carries data.
3. **FTS5 probe** (§2.4).
4. **Full suite:** typecheck, worker-typecheck (until removed), lint, 65 tests,
   production build, and a new **live-but-local** end-to-end smoke test that
   registers a customer, adds to cart, checks out COD, and reads the order back
   through the admin API.
5. **Pricing regression:** the existing `tests/pricing.test.ts` must keep passing
   against Turso, because money math is the one thing we cannot get wrong.

### 7.3 If live D1 data ever needs copying

Because `0003` was never applied to live D1, a naive `dump | restore` would
produce a database missing 4 tables, 24 columns, 1 FTS table and 12 indexes.
The correct order is: restore the dump into a scratch SQLite file → apply `0003`
additively → verify with §7.2 step 1 → then push to Turso. Never re-run `0001`
or `0002`. Never apply migrations to the live D1.

### 7.4 Rollback

| Failure | Rollback |
|---|---|
| Turso adapter wrong | revert Phase 1 commit; D1 and `maharani-web` are untouched and still deployable |
| FTS5 unavailable | the fallback in §2.4, no rollback needed |
| Cloudinary quota exhausted | images degrade to placeholders; no data loss; originals still in Neon |
| Anything worse | **git revert** to `740bd34`; Cloudflare still holds the last working state |

---

## 8. Environment variables and security

### 8.1 Variables (names only — no values in this repo, ever)

| Variable | Where | Secret? | Purpose |
|---|---|---|---|
| `TURSO_DATABASE_URL` | Vercel (all envs) | no | `libsql://…` endpoint |
| `TURSO_AUTH_TOKEN` | Vercel | **yes** | DB auth |
| `CLOUDINARY_CLOUD_NAME` | Vercel | no | delivery base |
| `CLOUDINARY_API_KEY` | Vercel | semi | signing |
| `CLOUDINARY_API_SECRET` | Vercel | **yes** | signing — server only |
| `CLOUDINARY_UPLOAD_FOLDER` | Vercel | no | folder prefix |
| `NEON_S3_ENDPOINT` / `NEON_S3_BUCKET` / `NEON_S3_ACCESS_KEY` / `NEON_S3_SECRET_KEY` | Vercel | keys **yes** | originals only |
| `APP_ENV` | Vercel | no | `production` / `preview` |
| `APP_ORIGIN` | Vercel | no | comma-separated allowed origins for the CSRF guard |
| `AUTH_SECRET` (if added) | Vercel | **yes** | only if we move to signed sessions |
| `RESEND_API_KEY`, `MAIL_FROM` | Vercel | key **yes** | optional transactional email |

`.env.local` is already git-ignored; `.env.example` carries empty placeholders
only. **No secret is ever committed, and I will not ask you for any value.**

### 8.2 Security carried over unchanged

PBKDF2-SHA256, 600,000 iterations, 16-byte salt, constant-time comparison;
12–128 character password policy; `HttpOnly` + `SameSite=Lax` + `Secure`
session cookies; token hashes only in `sessions`; same-origin CSRF guard on every
cookie-authenticated mutation; DB-backed rate limiting on auth; role-based admin
access (`admin` / `manager`); server-side validation of every price, discount,
MOQ, stock level and pincode; audit log on every admin mutation.

### 8.3 Security changes forced by the move

| Item | Change |
|---|---|
| Serverless rate limiting | `auth_attempts` is already DB-backed, so it keeps working — but it now costs **rows written**. At 10M writes/month (§9) this is fine; it is the one place to watch. |
| `/api/media/*` | No longer a byte proxy. Cloudinary URLs are public-by-design; the "only registered media is served" check moves to the DB lookup that produces the URL. **Consequence: Cloudinary URLs are unguessable-but-public**, which is normal for product images but must be a conscious decision. If we need private delivery, that is a signed-URL feature and it costs transformations. |
| `next/image` | Needs a remote pattern for `res.cloudinary.com`. |
| Localhost | `lib/api-origin.ts` and its `127.0.0.1` fallback are deleted, not carried over. |

---

## 9. Free-tier limits and no-card requirements

Everything below is **no card required** and **₹0**.

| Service | Free allowance | What breaks first | Mitigation |
|---|---|---|---|
| **Turso** | 5 GB storage, 500M rows read/mo, **10M rows written/mo**, 100 DBs, 1-day restore | **writes** — a 2,000-product catalogue with orders is far below 10M, but an "insert a row per page view" pattern would not be | no per-view logging; rate limits batched; audit only on real mutations |
| **Neon** | 5 GB object storage, **5 GB egress shared with Postgres**, 1 GB Postgres, 100 CU-h | egress, if originals are served publicly | originals are **never** served to browsers; Cloudinary serves |
| **Cloudinary** | **25 credits/mo** (rolling 30d) = 1 GB storage or 1 GB bandwidth or 1,000 transforms | bandwidth/transforms at ~6,000 images under real traffic | `f_auto,q_auto`, cached derivatives, usage meter at 70/90%, drop Neon originals first if tighter |
| **Vercel Hobby** | 100 GB transfer, 1M invocations, 4 CPU-hours, 5,000 image transforms, 1 seat | **the ToS, not the quota** — see §10 | explicit stop-before-launch gate |

**Explicit ₹0 commitments:** no card is entered anywhere; no Overages switch is
turned on (Turso blocks the DB rather than billing); no Vercel Pro; no paid
Cloudinary plan. If a limit is hit, the answer is **stop and report**, not
upgrade.

---

## 10. Hosting terms risk — recorded, not buried

Vercel's Terms of Service §4 (updated 2026-10-19): *"You shall only use the
Services under a Hobby plan for your personal or non-commercial use."* Vercel's
own licensing guidance lists *"advertising a product or service for sale"* and
*"any method of requesting or processing payment from visitors"* as commercial,
and states all commercial usage requires Pro or Enterprise. The Terms also
reserve the right to *"shut down and terminate projects or deployments using the
Hobby plan without notice"*.

A Cash-on-Delivery storefront is commercial by that definition.

**Recorded decision:** Hobby is used for **development and testing only**.
Maharani Mart **will not be launched commercially on Hobby**. Before any
commercial launch we stop, compare Vercel Pro ($20/seat/mo) against alternatives,
and proceed only on your explicit approval. No card, no Pro, no migration now.

---

## 11. Testing and deployment plan

### 11.1 Gate after every phase (non-negotiable)

```
typecheck → lint → 65 tests → production build → check:prod (rewritten for Vercel)
```

Plus a new **`npm run test:smoke`** that boots the Next.js server, registers a
customer, adds to cart, places a COD order against a throwaway SQLite file, and
reads it back through the admin API.

### 11.2 Phases and gates

| Phase | Work | Gate | Approval needed |
|---|---|---|---|
| **1** | `Db` interface, `TursoDb`, local SQLite adapter rename, `scripts/turso-migrate.mjs` (offline-capable), **FTS5 probe first** | full gate + schema-equality script | yes |
| **2** | Mount API in `app/api/[...path]/route.ts`; delete `api-origin.ts`; wire `next.config.ts` | full gate + smoke | yes |
| **3** | Cloudinary storage driver + folder layout + usage meter + delete confirmation; additive `0004_cloudinary_media.sql`; Neon originals | full gate + media tests + upload smoke | yes |
| **4** | Remove Cloudflare files/deps; docs rewrite | full gate | yes |
| **5** | Catalogue hardening for 2,000 products: CSV import, pagination, image bulk tooling | full gate + import of a 2,000-row fixture | yes |
| **6** | Design polish on the existing orange/navy system (own design) | visual review by you | yes |
| **7** | Vercel project setup, env vars, preview deploy (**requires your go-ahead**) | live smoke | **explicit** |
| **8** | Launch readiness: security pass, backups, cost review, hosting decision (§10) | — | **explicit** |

No phase starts before the previous one's gate is green and you have said go.

### 11.3 What "done" will mean

Every phase reports: files changed, tests actually run with their real output,
anything not tested (and why), and anything that got slower or costlier. No
feature is claimed complete without a passing test that exercises it.

---

## 12. Open questions for you

1. **`0004` media columns** — approve the additive migration in §4.2 option A?
2. **Neon originals** — keep them (safety, costs Cloudinary storage budget) or
   Cloudinary-only (simpler, more bandwidth budget)?
3. **Private vs public image URLs** — accept Cloudinary's public-by-URL delivery
   model (§8.3)? Private delivery costs transformations.
4. **Commercial launch host** — confirm the stop-before-launch gate in §10.
5. **FTS5 fallback** — if Turso Cloud lacks FTS5, do I proceed with the indexed
   `LIKE` search described in §2.4, or stop and report first?

---

## 13. Summary of what changes, in one table

| Component | Today | After |
|---|---|---|
| Host | Cloudflare Workers (2) | Vercel (Next.js, 1 project) |
| Database | D1 `maharani` | Turso (same 24 tables, same SQL) |
| DB access | `env.DB` binding, 250 calls | `Db` interface, **same 250 calls** || Images | R2 private bucket + byte proxy | Cloudinary (CDN) + Neon originals |
| API transport | service binding over the network | in-process function call |
| Tests | 65/65 on SQLite | 65/65 on the same interface Turso implements |
| Cloudflare resources | live | **untouched, dormant, deletable later on request only** |
