# Security model (production)

## Authentication
* PBKDF2-SHA256, 600,000 iterations, 16-byte salt, 32-byte digest, constant-time
  comparison. Parameters are shared by the Worker (`security/password.ts`) and the
  admin CLI (`scripts/create-admin.mjs`) so they cannot drift.
* Sessions are opaque 32-byte random tokens stored in D1 (`sessions`), not JWTs.
  Revocable, expiring, no signing secret to leak.
* Cookies: `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` whenever
  `APP_ENV !== 'local'`.
* Login/registration are rate limited per email (`auth_attempts`).

## Authorisation
* `requireAdmin()` guards every `/api/admin/*` call in the Worker; the `/admin` layout
  guard is only a UX convenience, never the control.
* Customers get `403` on admin APIs; anonymous requests get `401`.
* No public admin registration route exists. Admins are created only by
  `scripts/create-admin.mjs`, which refuses existing emails.

## CSRF / origin
* Every mutating request must pass `sameOrigin()`, which compares the `Origin`
  (or `Referer`) header against `APP_ORIGIN`.
* The storefront proxy re-attaches the browser's real `Origin` when forwarding through
  the service binding, so the check keeps working without weakening.

## Trust boundaries
* The browser never sees a price it can influence: all pricing, MOQ, stock and delivery
  rules are recomputed server-side from D1.
* `POST /api/customer/checkout` re-validates the cart, the pincode and the minimum order
  before inserting the order, and the idempotency key prevents double submits.
* Product images are validated by magic bytes (JPEG/PNG/WebP/AVIF only), capped at
  2 MB and 5 per product, stored under server-generated random keys.

## Data exposure
* `/api/store/info` exposes only branding/contact fields.
* Media is served through `/api/media/<key>` and only for keys registered in D1.
* API responses are `cache-control: no-store`; the storefront sets HSTS, `nosniff`,
  `DENY` framing, `Permissions-Policy` and `noindex` on `/admin`.

## Audit
Every privileged action (catalogue, stock, orders, settings, account status, image
upload/delete) writes an `audit_logs` row with actor, action, entity and metadata.
