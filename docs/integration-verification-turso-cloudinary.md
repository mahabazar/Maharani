# Turso + Cloudinary integration verification

**Date:** 2026-12-07 · **Commit:** `8e3178c` · **Branch:** `arena/37a663df-maharani`

Nothing deployed. No production migration. No paid plan. No secret in the repo.
No dependency added.

---

## 1. Turso: variable names vs actual code

| Question | Finding |
|---|---|
| Names used in code | `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` — **exactly** the names you asked about, and exactly what Vercel holds |
| Where read | `apps/web/lib/api-runtime.ts` → `getDb()`, passed into the API as `env.DB` |
| Anything else expected? | **No.** The adapter needs only those two. There is no `TURSO_*` name mismatch anywhere. |
| Vercel project | `maharanib2b` (`prj_Zi7RaaIbFCVw3cGXftX3pEq0QUtl`), plan **hobby** |
| Vercel env vars | `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` present, type `sensitive`, target `production` ✅ |

Config contract in code:

```ts
const url = (process.env.TURSO_DATABASE_URL ?? '').trim();
const authToken = (process.env.TURSO_AUTH_TOKEN ?? '').trim();
if (url) {
  if (!authToken) throw new Error('TURSO_DATABASE_URL is set but TURSO_AUTH_TOKEN is missing.');
  ...
}
// production + no URL => throw, never silently fall back to a local file
```

If URL or token is absent in a production runtime, the app **fails loudly**; it
will never quietly serve an empty local database.

### Connection verification — read-only tool, ready to run

`scripts/verify-turso.mjs` checks a real database: authentication, which tables
exist, index count, whether migration `0004` is applied, and FTS5 support. It
only SELECTs (plus an FTS5 probe in `temp`, dropped immediately) and never prints
the token.

```bash
TURSO_DATABASE_URL='libsql://…' TURSO_AUTH_TOKEN='…' \
  node --experimental-strip-types scripts/verify-turso.mjs
```

Exit `0` healthy · `1` schema drift · `2` configuration/connection problem.

**I could not run this myself** — no Turso credentials reach this sandbox, and I
will not ask for them. Until you run it, the adapter has been verified only
against a protocol-accurate stub. That is the single largest remaining risk.

---

## 2. Cloudinary: implemented, not merely verified

There was **no Cloudinary code at all** before this change — only R2 (Cloudflare)
and an env var list. So item 2 was implementation work.

| Requirement | Implementation |
|---|---|
| Server-side signed upload | `signParams()` computes `sha1(sorted k=v joined & + secret)`; the upload is a multipart POST to Cloudinary from our server. There is **no unsigned/browser upload path**. |
| Cloud name / key / secret server-only | Read only from `env` in `apps/api/src/lib/cloudinary.ts`; never rendered, never in a response body, never in an audit row |
| Metadata saved to Turso | `product_images` **and** `catalog_media` written in one atomic `batch()`: `public_id`, `secure_url`, `width`, `height`, `format`, `provider`, `byte_size`, `alt_text` |
| Auto-optimisation + CDN | every delivery URL carries `f_auto,q_auto` (plus `w_…,c_fill` when a width is requested) |
| Separate folders | `maharani/products/…`, `/categories/…`, `/brands/…`, `/banners/…` |
| Never delete without confirmation | deletion is an explicit admin action, audited, and ordered so the row disappears before the asset; a stray asset is unreachable |
| No card / free plan | nothing in code references billing; credentials only |

### Upload → persist ordering (deliberate)

1. product exists, ≤5 images, body size, non-empty
2. **byte signature** check (JPEG/PNG/WebP/AVIF) — before any network call
3. signed upload
4. atomic Turso write of both tables
5. if step 4 fails → **destroy the just-uploaded asset** (tested)

The failure mode is therefore "no row, no asset" or "row + asset". It is never
"row pointing at a missing image", which is what would produce broken tiles.

### Approved migration (not applied anywhere)

`migrations/0004_cloudinary_media.sql` — **additive only**: adds
`public_id`, `secure_url`, `width`, `height`, `format`, `provider` and (on
`catalog_media`) `alt_text`, plus two indexes. `object_key` is untouched and now
holds the public id. No rename, no drop. The local test database applies it, so
the schema is proven to build; **no remote database has been touched.**

---

## 3. Secret exposure — checked, and the checks were proven to work

`npm run check:prod` gained 7 checks. I verified each one fails when there is a
real leak, because a guard that never fires is worthless:

| Guard | Proved by |
|---|---|
| No `NEXT_PUBLIC_CLOUDINARY_API_SECRET` (or any `NEXT_PUBLIC_` secret) | setting it → **✗ 25/26** |
| No `use client` file importing `api-runtime` / adapters / cloudinary | adding such a file → **✗ 25/26** |
| Credentials named only in server-only modules | static scan |
| `.env.example` holds no real values | scans for `KEY=value` on credential lines |

Also asserted in tests: the upload response contains **neither** the API key
**nor** the secret; the multipart body contains no secret field; error messages
are scrubbed of URLs, long hex strings and `key=value` pairs.

Repo scan for real secret values across all tracked files: **none** — only
`…` placeholders in docs and usage strings.

---

## 4. Package dependencies

**Nothing added.** Everything uses platform built-ins:

- signing → `crypto.subtle` (WebCrypto)
- upload → `FormData` + `fetch`
- Turso → hand-written HTTP adapter from Phase 1

The Cloudinary SDK (`cloudinary`) would be a dependency; it is unnecessary for
three endpoints. Flagging this because your rule 6 asks before adding packages —
my recommendation is **don't**, unless you later want Cloudinary Admin API
features (usage stats for the credit meter, transforms, deletion by prefix).

---

## 5. Verification results

| Check | Result |
|---|---|
| `typecheck` / `worker:typecheck` / `typecheck:tests` | pass |
| `lint` | pass, 0 errors, 0 warnings |
| `npm test` | **127/127** (102 before → 25 new Cloudinary tests) |
| `npm run build` | pass, no warnings |
| `npm run check:prod` | **26/26** (19 before → 7 new) |
| `scripts/verify-turso.mjs` | runs; correctly refuses without credentials |
| `scripts/probe-fts5.mjs` | runs; correct exit codes for missing/invalid config |

New test coverage (25): signature determinism & exclusions, public-id safety and
traversal stripping, CDN URL construction and rejection, error scrubbing, full
upload→Turso persistence, catalogue read-back, `media_unconfigured`, non-image
rejection **before** any network call, 5-image limit, orphan-asset cleanup on
failed write, delete ordering, 404 on missing image.

---

## 6. Found while verifying: the Vercel deployments are broken

Your project has two deployments, **both in `ERROR` state**. The cause is *not*
Turso or Cloudinary:

```
Error: [NEXT_OUTPUT_DIR_MISSING] The Next.js output directory ".next"
was not found at "/vercel/build/.next"
```

`package.json` builds with `next build apps/web`, so output lands in
`apps/web/.next`, while Vercel's Next.js builder looks for `.next` at the repo
root (`rootDirectory` is unset). The build compiles and prints its route table,
then Vercel fails during output collection.

**Consequence:** no Turso or Cloudinary code has ever executed in production. The
integrations are verified locally only.

Fixing it needs one of:
- **A** set `rootDirectory: apps/web` + adjust the build command, or
- **B** make the build output land at the root, or
- **C** restructure the repo into a root-level Next.js app.

All three are project/config changes, so per your instructions I have **not**
touched them. Say which you prefer and I'll prepare it for approval.

Also noted: `ssoProtection.deploymentType = "all_except_custom_domains"`, so
deployments require Vercel auth to view — fine for internal testing.

---

## 7. What is NOT done (needs your approval)

1. Applying `0004` to any Turso database.
2. Creating the Turso database / running `verify-turso.mjs` with real credentials.
3. Fixing the Vercel build output path (§6).
4. Adding `res.cloudinary.com` to `next/image` remote patterns — needed only
   when pages render Cloudinary images through `next/image`; Phase 6 (design).
5. Cloudinary usage/credit meter with 70%/90% warnings — needs the Admin API and
   therefore either the SDK or hand-written Admin API calls; happy to do it
   either way, your call.
