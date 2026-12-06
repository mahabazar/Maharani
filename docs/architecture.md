# Architecture and capacity baseline

## Components

- `apps/web`: Next.js App Router customer UI and separate `/admin` interface foundation.
- `apps/api`: Cloudflare Worker API, independently typed and runtime-neutral.
- D1: SQLite relational store; all money is integer paise.
- R2: image object storage when implemented, with object keys and metadata in D1.
- `packages/shared`: contracts reusable without importing server secrets or Node-only modules.

The Worker is the trust boundary. It will own authentication, authorization, product pricing, inventory, and order creation. All user input is validated server-side; SQL must use bound parameters. Checkout validates address ownership and configured Gaya, Bihar pincode eligibility, applies COD only, and conditionally updates stock. Order items and address details are snapshots. The schema is a foundation and does not yet implement these behaviors.

## Business constraints

Gaya, Bihar delivery only to configured areas; COD only; no OTP; no WhatsApp ordering. At least 2,000 products are a supported target. Piece and carton pricing, pack size, minimum quantities, and bulk rules are server-validated. No demo data is seeded. Customer and admin interfaces are separate; admin access must be authenticated and role-checked before any management API is implemented.

## Data schema

See `migrations/0001_initial_schema.sql` for D1-compatible SQLite tables, foreign keys, checks, and query indexes. IDs are opaque text identifiers, timestamps are integer Unix values, and prices are integer paise. Referenced rows use restrictive deletes; preserve order history and deactivate catalog entities instead of removing them. Migrations are append-only and must be tested against local D1 before deployment.

## Pagination, indexing, and growth

All list APIs must require bounded pagination and deterministic ordering. Use keyset/cursor pagination for large or changing order/product lists where practical; otherwise cap page size and use stable indexed ordering. Never fetch an unbounded catalog or report set. The initial migration indexes catalog filters/order, order histories, operational status, images, inventory, delivery eligibility, and audit queries. Validate actual query plans and performance with representative data (including 2,000+ products) before declaring scale tested.

Review D1 storage and usage against current Cloudflare limits before provisioning and on a documented schedule. Track database bytes, row counts, query/Worker errors and limits; track R2 bytes, object counts, uploads and failed deletions. Use available Cloudflare account usage views/manual logs; no paid monitoring service is assumed. Configure alert thresholds only after verified quota information and an approved no-cost mechanism. If free capacity is near exhaustion, stop or request approval before spending.

## Image controls

R2 object storage is not wired in Phase 1. On implementation, authorize every upload/delete, verify MIME and file signature, restrict formats, enforce per-file and per-product count/byte caps, use random object keys, and store metadata in D1. Optimize to display sizes, remove unnecessary metadata, and serve responsive modern formats where supported. Do not accept arbitrary remote hosts for Next.js images. Monitor storage use and provide an orphan-object reconciliation procedure.

## Security

No secrets are committed. `wrangler.toml` contains only local placeholders. Future password hashing must use a Worker-compatible modern algorithm with vetted parameters; sessions must be opaque, revocable, secure, HttpOnly, and SameSite. Apply role checks per admin endpoint, CSRF defenses for cookie-authenticated mutations, request validation, rate controls, and audit logs. This foundation has no implemented authentication or business API except a health route.

## Runtime compatibility assessment (2026-12-06)

Checked npm registry metadata for Next.js, OpenNext Cloudflare, Wrangler, and Tailwind. OpenNext Cloudflare 1.20.20 peer range accepts Next.js `>=16.4.5` and Wrangler `^4.148.0`; selected ranges are Next `^16.5.0`, Wrangler `^4.171.0`. Next requires Node `>=20.9.0`. OpenNext README describes regular Next dev and Wrangler local preview. This establishes declared dependency compatibility, not successful deployment or compatibility of all features. Validate with local OpenNext build/preview and staging before any production action. No account binding or production resource is configured.
