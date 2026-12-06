# Developer setup

1. Install Node.js 22.6+ (Node 22 LTS recommended) and npm. The application itself supports Next.js's Node 20.9 minimum, but the built-in TypeScript test runner requires Node 22.6+.
2. Run `npm install` from the repository root.
3. Run `npm run db:local` to apply migrations to Wrangler's local D1 emulator. This is local-only.
4. Run `npm run worker:dev` in one terminal and `npm run dev` in another. The local web app proxies `/api/*` to the Worker.
5. If exercising an admin login, follow the local-only bootstrap instructions in `README.md`.
6. Run `npm run typecheck`, `npm run worker:typecheck`, `npm run test`, `npm run lint`, and `npm run build`. The `/admin` route is server-side protected; operational management features are not implemented yet.

No Cloudflare account, remote D1/R2, billing activation, or secret is needed for the web foundation. `wrangler.toml` has a local placeholder ID only. Do not use any production command or add account credentials in files. Review current Cloudflare quotas before provisioning any remote free-tier resource.
