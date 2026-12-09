/**
 * The API surface the Next.js app mounts, expressed without any Cloudflare types.
 *
 * `apps/api/src/index.ts` already exports `{ fetch(request, env) }`, which is the
 * shape a Worker uses. On Vercel there is no Worker: the same handler is called
 * in-process from a Next.js route handler. Declaring the shape here lets
 * `apps/api` drop `@cloudflare/workers-types` from its public signature while
 * the handler body stays untouched.
 */

/** Request handler: exactly the `ExportedHandler`-lite contract we already satisfy. */
export interface ApiHandler<E = unknown> {
  fetch(request: Request, env: E): Promise<Response>;
}

export interface ApiExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException?(): void;
}
