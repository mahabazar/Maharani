# Cloudflare deployment runbook (Phase H)

Everything here is **local preparation first**. Nothing is deployed, no resource is
created, and no Cloudflare setting changes without explicit owner approval.

Target architecture:

```
Browser ──HTTPS──> maharani-web  (storefront Worker, Next.js 16 + OpenNext)
                        │
                        └── service binding "API" (private, no public URL)
                                  │
                                  └──> maharani  (existing API Worker)
                                            ├── D1 database "maharani"  (owned by nobody else)
                                            └── R2 bucket "maharani-media" (product images)
```

---

## 0. Facts to know before starting

| Fact | Value / consequence |
| --- | --- |
| Existing API Worker | `maharani` — **must never be overwritten**. Its repo config name is `maharani-mart-api-local`, so a careless `wrangler deploy apps/api` would *create* a new Worker, never replace yours. |
| D1 database | name `maharani`, id `b8ed8b97-c38d-4cce-be8a-710445fbda73`. Owned by the API Worker only. |
| Web Worker | `maharani-web` — new, defined in `apps/web/wrangler.jsonc`. Deploys only via `scripts/deploy-web.mjs`, which refuses any other name. |
| Free-plan reality | Workers Free allows **10 ms CPU per request**. Server-rendered Next.js pages typically exceed this, so the storefront will likely return `Error 1102 (CPU exceeded)` on the free plan. The API Worker (light JSON + one or two D1 queries) fits comfortably. Plan A/B in section 7 covers this. |
| Sessions | opaque random tokens in D1 — there is no `SESSION_SECRET` to manage or rotate. |

---

## 1. Reconcile the live database (read-only, run this first)

```bash
# 1a. Snapshot the LIVE schema (SELECT only, nothing is written)
npm run db:snapshot:remote          # writes .recon/remote.json

# 1b. Build the reference schema from migrations/*.sql in a temp dir
node scripts/d1-reconcile.mjs --write-reference .recon/reference.json

# 1c. Compare
npm run db:reconcile -- .recon/remote.json
```

Read the output:

* **"No blocking drift"** → the live schema already matches the repo. Only history
  rows may be missing.
* **"DRIFT — missing table/column"** → do **not** run `migrations apply`. Write an
  additive `0004_*.sql` that only creates what is missing, then re-check.

If only history rows are missing, record them **without touching data**:

```bash
# 2a. Back up first (required by the script)
npx wrangler d1 export maharani --remote --config apps/api/wrangler.toml \
  --output backups/maharani-$(date +%F).sql

# 2b. Dry run — prints the single INSERT it would perform
node scripts/baseline-migrations.mjs --snapshot .recon/remote.json \
  --backup backups/maharani-$(date +%F).sql

# 2c. Only after reading 2b:
node scripts/baseline-migrations.mjs --snapshot .recon/remote.json \
  --backup backups/maharani-$(date +%F).sql --confirm
```

`baseline-migrations.mjs` refuses to run if the schema has drifted, if the backup is
missing or suspiciously small, or if there is no drift but history is incomplete.

**Never** run `wrangler d1 migrations apply … --remote` until 1c is clean, and never
delete tables or use `--force`.

---

## 2. Create the R2 bucket (only when you approve)

```bash
npx wrangler r2 bucket create maharani-media
```

Then uncomment the block in `apps/api/wrangler.toml`:

```toml
[[r2_buckets]]
binding = "MEDIA"
bucket_name = "maharani-media"
```

and deploy the API Worker **with its production name** (see section 5). Until this is
done the admin image panel shows "R2 not set up yet" and every other feature works.

R2 free tier: 10 GB stored, 1 M Class-A + 10 M Class-B operations per month, **zero
egress charges**. Product photos at 2 MB and 5 per product support thousands of SKUs
inside the free tier.

**Orphan policy:** the media route only serves keys registered in `product_images` /
`catalog_media`, so an object left behind by a failed delete is unreachable, not public.
The orphan listing query lives in section 8.

---

## 3. Set production variables

Variables belong to the Worker, not to git. Use the dashboard (Worker → Settings →
Variables) or:

```bash
# API Worker
npx wrangler secret put APP_ENV      --name maharani   # value: production
npx wrangler secret put APP_ORIGIN   --name maharani   # value: https://maharani-web.<subdomain>.workers.dev
```

`APP_ENV=production` is what makes session cookies `Secure`. `APP_ORIGIN` is the
comma-separated CSRF allow-list and **must** contain the exact storefront origin.

```bash
# Web Worker (plain vars are fine, they are not secrets)
# Already in apps/web/wrangler.jsonc → vars:
#   APP_ENV=production
#   NEXT_PUBLIC_SITE_URL=https://maharani-web.<subdomain>.workers.dev
```

> `MAHARANI_API_ORIGIN` is **not** used in production. The service binding replaces it,
> and the build refuses a non-HTTPS value if you set one.

---

## 4. Create the real administrator

```bash
node scripts/create-admin.mjs owner@yourdomain.com            # local
node scripts/create-admin.mjs owner@yourdomain.com --remote --confirm-production
```

Safety properties: hidden TTY password entry (never argv), PBKDF2 parameters identical
to the Worker, refuses existing emails (no privilege escalation), requires typing the
database id back for the live target, audit-logs the creation, and deletes its temp
SQL file immediately.

There is no public admin registration route, and the demo credentials used during local
development (`admin@maharanimart.test`) exist only in the local emulator.

---

## 5. Deploy the API Worker (only after approval)

The repo name must be changed **in the same commit that you approve deploying**, because
`wrangler deploy` creates or updates the Worker whose name is in the config:

```toml
# apps/api/wrangler.toml
name = "maharani"      # was: maharani-mart-api-local
```

```bash
npx wrangler deploy --config apps/api/wrangler.toml --dry-run   # inspect first
npx wrangler deploy --config apps/api/wrangler.toml            # then deploy
```

The `--dry-run` output must show the `DB` binding pointing at
`b8ed8b97-c38d-4cce-be8a-710445fbda73` before you deploy.

---

## 6. Deploy the storefront Worker

```bash
npm run cf:build                # next build + OpenNext + wrangler --dry-run
npm run cf:deploy:web           # real upload (guarded, --approve is built into the script)
```

Guards that run before any upload:

* config name must be exactly `maharani-web`;
* no `d1_databases` in the web config;
* the `API` service binding to `maharani` must exist;
* no `localhost`/`127.0.0.1` anywhere in the config;
* a dry run always precedes the real deploy.

---

## 7. Free plan: what actually works

| Component | Free plan verdict |
| --- | --- |
| API Worker (`maharani`) | **Works.** JSON + 1–3 D1 queries per request stays inside 10 ms. |
| D1 | **Works.** 5 M row reads/day, 100 k writes/day, 5 GB. A 2,000-product catalogue with indexed pagination is far below this. |
| R2 media | **Works.** 10 GB + generous op allowances, no egress fees. |
| Storefront (`maharani-web`) | **At risk.** SSR of a React page commonly exceeds 10 ms CPU → Cloudflare returns Error 1102. |

If the storefront exceeds 10 ms (measure with the Workers dashboard "CPU time" metric
after a real request), the options are, in order:

1. **Workers Paid, $5/month** — 30 s CPU, 10 M requests included. One line in the
   dashboard; requires your approval because it is a paid plan.
2. Keep the storefront on Free and **reduce work per request** — no option is free
   and complete today; the catalogue, cart and admin all need server rendering.
3. Serve the storefront from a static export — not possible without dropping the cart,
   account and admin features.

**Nothing in this phase activates a paid plan.** Realistic running cost of the whole
stack: ₹0/month until CPU forces the upgrade, then ≈₹430/month (Workers Paid) with D1
and R2 still inside their free allowances.

---

## 8. Operations

```bash
# Orphaned R2 objects (registered nowhere) — read-only
npx wrangler d1 execute maharani --remote --config apps/api/wrangler.toml --json \
  --command "SELECT object_key FROM catalog_media WHERE object_key NOT IN (SELECT object_key FROM product_images)"

# Backup
npx wrangler d1 export maharani --remote --config apps/api/wrangler.toml --output backups/$(date +%F).sql

# Health
curl -s https://maharani-web.<sub>.workers.dev/api/health
```

Rollback: `npx wrangler rollback --name maharani-web` returns the storefront to the
previous version; the API Worker and database are untouched by it.
