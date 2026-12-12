# Vercel deployment settings (Variant 2)

**Status:** prepared, **not applied**. No dashboard setting has been changed and
nothing has been deployed. This document records the exact settings to enter when
you approve deployment.

## Why Variant 2

`package.json` builds with `next build apps/web`, so the real Next.js output is
`apps/web/.next`, while Vercel's Next.js builder inspected `<root>/.next` and
failed with:

```
Error: [NEXT_OUTPUT_DIR_MISSING] The Next.js output directory ".next"
was not found at "/vercel/build/.next"
```

There is **no `apps/web/package.json`**, so pointing Root Directory at `apps/web`
(Option A as originally written) cannot work:

| Local reproduction | Result |
|---|---|
| `cd apps/web && npm install` | nothing installed — `ENOENT: Could not read package.json` |
| `cd apps/web && next build` | `The module 'react' was not found` · `Could not find the Next.js package (next/package.json)` |

Vercel installs *inside* the Root Directory, so Option A fails at install, and
even if install were forced to the repo root, output would still land in
`apps/web/.next` — leaving the original error untouched. Variant 2 fixes the
actual cause (the output path) and changes nothing else.

## Settings to enter in the Vercel dashboard

Project: **`maharanib2b`** (`prj_Zi7RaaIbFCVw3cGXftX3pEq0QUtl`, team
`team_G5lv6S60UtHInYAwC8ybWBNn`)

| Setting | Current value | Set to |
|---|---|---|
| Framework Preset | Next.js | **Next.js** (no change) |
| **Root Directory** | *(empty)* | **(empty — repo root)** (no change) |
| **Install Command** | *(empty → default)* | **`npm ci`** |
| **Build Command** | *(empty → default `npm run build`)* | **`npm run build`** |
| **Output Directory** | *(empty)* | **`apps/web/.next`** ← the actual fix |
| Node.js Version | 26.x | **26.x** (no change) |
| Include files outside root directory | on | on (no change) |

Only **two** values effectively change: `outputDirectory` and the explicit
`installCommand`. `buildCommand` is written out explicitly so a future change to
`package.json` cannot silently redirect it.

## Environment variables — all five preserved

Verified live against the Vercel API. All are `sensitive`:

| Key | Type | Target | ID |
|---|---|---|---|
| `TURSO_DATABASE_URL` | sensitive | production | `fxyhnPwElmhwnlwx` |
| `TURSO_AUTH_TOKEN` | sensitive | production | `CrYz7Ta6Es8U7p4b` |
| `CLOUDINARY_CLOUD_NAME` | sensitive | production | `Fk9koAARkOXHenLI` |
| `CLOUDINARY_API_KEY` | sensitive | production | `JpOIpCWFNpzioKrV` |
| `CLOUDINARY_API_SECRET` | sensitive | production | `EDLCzCQmc91TKNE2` |

Variant 2 keeps the same project and the same Root Directory, so **none of these
need to be touched or re-entered**. This is the main reason Variant 2 was chosen
over Variant 1: a project re-creation (which happened once already on Cloudflare,
where the project came out as `Workers Builds: maharani`) would lose all five.

### Two gaps in the current variable configuration

1. **`preview` is not a target.** All five are `production`-only. A preview
   deployment therefore runs with no database and no Cloudinary — it will boot
   but every catalogue/admin request fails. If you want preview deploys to be
   testable, the target must become `production, preview`. That is a dashboard
   change, so it is listed here as a decision, not done.
2. **Values are unverified.** They are `sensitive`, so the API returns an empty
   `value`. I have never confirmed the values are non-empty or correct — that is
   exactly what `scripts/verify-turso.mjs` is for, and it needs one manual run.

## Deployment behaviour notes

- `deploymentExpiration: 30` days — Hobby expires old deployments after 30 days.
- `deploymentsToKeep: 10`.
- `ssoProtection: all_except_custom_domains` — preview URLs need a Vercel login.
  Expected for an internal preview; this is not a public launch.
- `gitProviderOptions.createDeployments: "disabled"` yet previews exist for
  `arena/37a663df-maharani`, so pushes to this branch do trigger previews.
- The last two previews (`dpl_ERn6LnH4wxGZvgV673BqpmQDfZaw` at `8e3178c`,
  `dpl_3Wf8kmFVcUBX1mqcPGvPDM9P1ms8` at `b093d20`) both ended `ERROR` on the
  output-directory problem.

## `.vercelignore`

The repository root is the deploy root, so a small ignore file stops local state
and backups from ever being uploaded:

```
node_modules/   apps/web/.next/   .open-next/   apps/web/.open-next/   .next/
.data/   .recon/   backups/   coverage/
*.sqlite   *.sqlite-journal   *.db   *.log
.env   .env.local   .env.*.local   .DS_Store
```

`backups/` and `.data/` matter most: they can hold a copy of the database, and
without this file they would be uploaded with every deployment.

## What still has to happen before this can succeed

| # | Blocker | Notes |
|---|---|---|
| 1 | Dashboard settings above | needs your approval; no deploy |
| 2 | Turso schema not migrated | build will pass, pages will error until `0001`–`0004` are applied to Turso |
| 3 | `verify-turso.mjs` never run against real Turso | proves credentials, tables, FTS5 |
| 4 | Preview env vars absent | see gap 1 above |

**Not yet proven:** that Vercel's Next.js builder accepts a custom
`outputDirectory` of `apps/web/.next`. I could not run `vercel build` here
(`api.vercel.com` is unreachable from this sandbox). Local builds confirm the
artifacts — `apps/web/.next/BUILD_ID` and `routes-manifest.json` — are produced
correctly; only the Vercel-side wiring is unverified. The first preview
deployment is the real test.

## Rollback

If the custom output directory misbehaves, clear the Output Directory field. The
prior behaviour (and prior error) returns; nothing in the repository depends on
it, and no code changes are involved.
