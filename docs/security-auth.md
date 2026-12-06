# Authentication and access control

## Routes and roles

- `POST /api/auth/login`: email/password login; generic failure message; same-origin `Origin` required; JSON body limited to 4 KiB.
- `GET /api/auth/me`: returns the current user's ID, email, app role, and expiry, or 401.
- `POST /api/auth/logout`: same-origin required; revokes the current session and expires the cookie.
- `/api/admin/**`: Worker checks a valid, unexpired session and admin membership on every request. Customer role receives 403; no session receives 401.
- `/admin/**`: Next.js server layout asks the Worker to validate the session before rendering nested pages. It redirects if the Worker says no admin or is unavailable (fail closed). UI visibility is not an authorization control.
- `/api/customer/**`: requires a valid customer session and denies admin-only access by role.

Management endpoints are not implemented yet; an authenticated `/api/admin/**` request currently receives 501 after role checks. Do not treat that as a completed admin panel.

## Passwords and sessions

Passwords are hashed in the Worker using Web Crypto PBKDF2-HMAC-SHA-256 with 600,000 iterations, a cryptographically random 16-byte per-user salt, and 32-byte derived key. Encoded hashes include algorithm and work factor for future migration. Password length is 12–128 characters. Hash verification uses a constant-time byte comparison and the unknown-user path performs a dummy derivation to reduce account enumeration timing. Passwords are never logged or returned.

Session IDs are opaque 256-bit random tokens. D1 stores only SHA-256 token digests, never raw session tokens. Sessions expire after seven days; expiry is checked on each authenticated request. Logout deletes the session record and clears the cookie. Sessions are not rotated on privilege changes yet; admin role changes should revoke all that user's sessions in the later customer/admin management phase.

Cookie flags: `HttpOnly; Secure; SameSite=Lax; Path=/`, seven-day max-age. Secure is always set, including local HTTPS-capable development; browser behavior on plain HTTP localhost should be verified in the developer's browser.

## Request protections

Login and logout mutations require an Origin exactly matching configured `APP_ORIGIN` (local default config is first-party localhost:3000). SameSite=Lax is defense-in-depth, not a substitute for the Origin check. Keep API requests same-origin through the Next rewrite. Login throttling uses a SHA-256 key derived from normalized email and Cloudflare's connecting IP, with eight attempts per 15-minute window; no raw IP/email is stored in the throttle table. Ensure the Worker is deployed behind Cloudflare before trusting `CF-Connecting-IP` in a public deployment. Add global edge rate controls and monitoring before public launch.

All data access uses D1 prepared/bound parameters. Admin authorization is checked before any `/api/admin` endpoint handling. Do not add a protected route outside these guards; keep all admin pages nested under the protected Next layout and all admin APIs under `/api/admin`.

## Local first-admin bootstrap

After applying the local migration, run `npm run admin:create-local -- <email>` in an interactive terminal. The script is hard-wired to Wrangler `--local`, refuses when an admin exists, reads password input without echo, hashes in Node's built-in crypto using the same PBKDF2 format, writes temporary SQL with restrictive file mode, and removes the temporary directory. It does not support or target remote databases. Never put a password in shell arguments, source, repository config, or GitHub.

## Limitations and follow-up requirements

- No customer self-registration or password reset flow is implemented. There is deliberately no email service; account recovery must be designed separately before customer launch.
- No MFA/OTP is implemented by requirement. Admin accounts should use unique strong passwords and tightly controlled devices.
- D1 throttle state may not guarantee global atomic rate limits at scale. Add Cloudflare rate limiting if/when available without billing, or another approved free option after verifying terms.
- Sessions are database-backed and checked per request; D1 availability is required for auth. No offline fallback.
- `MAHARANI_API_ORIGIN` and `APP_ORIGIN` must be explicitly configured for a deployed topology. No deployment configuration or remote resource is included.
- PBKDF2 is portable via Web Crypto but computationally expensive. Profile Worker CPU budgets under realistic login load; tune limits only with a reviewed migration/rehash strategy. No account enumeration guarantees are absolute.
- Rate-limit records need periodic cleanup. Expired session cleanup is also an operational maintenance task; expiry checks prevent use even before cleanup.
- Automated tests use an in-memory D1 test double for endpoint flows, plus local D1 migration checks. Test the actual Worker/D1 runtime before production.
