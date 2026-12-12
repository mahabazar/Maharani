# Maharani Mart

Maharani Mart is a mobile-first B2B wholesale storefront and admin platform for retailers in configured delivery areas of Gaya, Bihar. COD only; no OTP, WhatsApp ordering, demo catalog data, or paid integrations are part of the foundation.


## Production / Cloudflare (prepared, not deployed)

The storefront is packaged for a separate `maharani-web` Worker via the OpenNext
adapter and talks to the existing `maharani` API Worker through a private service
binding (the API has no public URL). Read `docs/cloudflare-deploy.md` before anything
else; `docs/deploy-steps-mobile.md` is the same flow as a phone checklist.

```bash
npm run check:prod        # 19 configuration + security invariants
npm run cf:build          # next build + OpenNext + wrangler dry run (uploads nothing)
npm run cf:deploy:web     # guarded publish of maharani-web only
```

Key guarantees built into the tooling:

* the deploy script refuses any Worker name other than `maharani-web`, refuses a D1
  binding in the web config, and requires the `API` service binding;
* there is no localhost fallback in a production build;
* `scripts/d1-reconcile.mjs` proves the live schema matches the repo before anything
  touches migrations, and `scripts/baseline-migrations.mjs` writes history rows only
  (never DDL) after a backup exists;
* R2 is integrated but the bucket is not created; uploads report `media_unconfigured`
  instead of failing silently.

## Status

Phase 2 of Maharani Mart is functionally complete locally: storefront, customer
accounts, wholesale catalog/pricing, cart and COD checkout, and the full admin panel.
Phase H (Cloudflare preparation) is complete **in code only** — no resource is created,
no setting is changed and nothing is deployed. See the Cloudflare section above.

## Requirements

- Node.js 22.6 or later (Node 22 LTS recommended; the built-in test runner uses Node's TypeScript stripping)
- npm 10 or later
- Cloudflare account only when you choose to configure/deploy; local development does not require one

## Local development

```sh
npm install
npm run dev
```

Open http://localhost:3000. The initial screen is an empty catalog state by design; there are no seeded products, categories, brands, customers, or orders.

## Checks

```sh
npm run typecheck
npm run worker:typecheck
npm run test
npm run lint
npm run build
```

## Worker and local D1

The Worker project is in `apps/api`. `apps/api/wrangler.toml` deliberately contains no account ID, remote database ID, secret, bucket binding, or production environment. The local D1 database is used only when you run a local command:

```sh
npm run worker:dev
npm run db:local
```

Migrations are under `migrations/`. They create the relational and authentication foundation with no business/demo rows. Never put secrets in `wrangler.toml`; use `wrangler secret put` only after explicit approval and after checking whether the intended resource/action could incur costs. No billing activation or production deployment is part of this phase.

## Authentication (Phase 2)

Start the local API and apply migrations before testing sign-in:

```sh
npm run db:local
npm run worker:dev
# in another terminal
npm run dev
```

The Next.js `/api/*` rewrite proxies to the local Worker at `http://127.0.0.1:8787`; `MAHARANI_API_ORIGIN` can override this server-side origin for an explicitly configured environment. Admin pages call the Worker session endpoint during server rendering and redirect when unauthenticated, non-admin, or unable to reach the auth API. Every `/api/admin` route family is authorized in the Worker too.

Create the first administrator only in the isolated local D1 database:

```sh
npm run admin:create-local -- admin@example.com
```

Run from an interactive terminal. Password entry is hidden; the script enforces 12–128 characters, hashes it using PBKDF2-SHA-256, inserts the user and admin role into local D1, and removes its temporary SQL file. The command hard-codes `--local` and has no remote mode. No default password exists. It refuses to create another bootstrap admin if one already exists. Apply migrations first. Never run this against real customer data.

Passwords use a random 16-byte salt and 600,000 PBKDF2-HMAC-SHA-256 iterations. Sessions use random opaque tokens; only SHA-256 token digests are stored in D1. The cookie is `HttpOnly; Secure; SameSite=Lax`, seven-day maximum age, and is revoked server-side at logout. Mutating login/logout requests require the configured same-origin `Origin`. Login attempts are rate-limited by a hashed email/IP key. No OTP, email/SMS, or external identity provider is used.

For a future deployed environment, set the server-only API origin and `APP_ORIGIN` to the correct first-party origins through reviewed deployment configuration. Do not use local defaults in production. That deployment wiring is not included or enabled in this phase.

## Repository layout

```text
apps/web/                  Next.js customer and admin interfaces
apps/api/                  Cloudflare Worker API skeleton
packages/shared/           Shared contracts and validation types
migrations/                Ordered D1 SQLite migrations
docs/                      Architecture, operations, backup and setup notes
```

## Next.js and Cloudflare compatibility

Phase 1 checked npm registry metadata on 2026-12-06. `@opennextjs/cloudflare` 1.20.20 declares peer support for Next.js `>=15.5.29 <16` or `>=16.4.5` and Wrangler `^4.148.0`; the selected Next.js range is `^16.5.0`, Wrangler `^4.171.0`. Next.js declares Node `>=20.9.0`; local runtime used for checks is recorded in the phase report. OpenNext's package instructions explicitly describe regular `next dev` for local development and an OpenNext build plus Wrangler for local Cloudflare preview. This confirms package-level compatibility, not successful production deployment or every runtime feature; those require a staging test and explicit approval.

Tailwind CSS 4 is configured through its PostCSS plugin. The project avoids Node-only APIs in Worker code. Keep UI routes and Worker API separated; shared modules must remain runtime-neutral.

## Cost and resource policy

Target spend is ₹0. No paid service, API, subscription, billing activation, or production resource is authorized. Verify current free-tier quotas and account requirements before provisioning D1/R2/Workers resources. Local dependencies and local D1 emulation do not activate paid Cloudflare resources. Domain purchase and paid CI are not included.

## Data safety

See `docs/architecture.md` and `docs/backup-recovery.md` for schema, capacity, export, restore, and portability requirements. Migrations are append-only. Export and restoration procedures must be tested before production use; no data deletion is part of this phase.
