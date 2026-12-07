import type { Env } from './types.ts';

export const SECURITY_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'x-frame-options': 'DENY',
  'cache-control': 'no-store',
};

export function json(body: unknown, status = 200, headers?: HeadersInit): Response {
  const output = new Headers(headers);
  output.set('content-type', 'application/json; charset=utf-8');
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    if (!output.has(key)) output.set(key, value);
  }
  return new Response(JSON.stringify(body), { status, headers: output });
}

export function fail(message: string, status = 400, fields?: Record<string, string>): Response {
  return json(fields ? { error: message, fields } : { error: message }, status);
}

export class HttpError extends Error {
  readonly status: number;
  readonly fields?: Record<string, string>;
  constructor(status: number, message: string, fields?: Record<string, string>) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.fields = fields;
  }
}

/** Same-origin guard for cookie-authenticated mutations (CSRF defence). */
export function sameOrigin(request: Request, env: Env): boolean {
  const isLocal = (env.APP_ENV ?? 'local') === 'local';
  let candidate = request.headers.get('Origin');
  if (!candidate) {
    const referer = request.headers.get('Referer');
    if (!referer) return isLocal && request.headers.get('sec-fetch-site') === 'same-origin';
    try { candidate = new URL(referer).origin; } catch { return false; }
  }
  let parsed: string;
  try { parsed = new URL(candidate).origin; } catch { return false; }
  const configured = (env.APP_ORIGIN ?? '').split(',').map((part) => part.trim()).filter(Boolean);
  if (configured.length > 0) return configured.includes(parsed);
  const requestOrigin = new URL(request.url).origin;
  if (parsed === requestOrigin) return true;
  if (isLocal) {
    try { return new URL(parsed).host === new URL(requestOrigin).host; } catch { return false; }
  }
  return false;
}

/**
 * Structural contract implemented by `Field<T>` in lib/validate.ts. Keeping the
 * Worker free of a runtime validation dependency keeps the bundle small.
 */
export interface Schema<T> {
  parse(input: unknown, path?: (string | number)[]): {
    ok: boolean;
    value?: T;
    issues?: { path: (string | number)[]; message: string }[];
  };
}

const MAX_JSON_BYTES = 32 * 1024;

export async function readJson<T>(request: Request, schema: Schema<T>): Promise<T> {
  if (!request.headers.get('content-type')?.toLowerCase().includes('application/json')) {
    throw new HttpError(415, 'Expected a JSON request body.');
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_JSON_BYTES) {
    throw new HttpError(413, 'Request body is too large.');
  }
  let payload: unknown;
  try { payload = JSON.parse(text); } catch { throw new HttpError(400, 'Invalid JSON request body.'); }
  const parsed = schema.parse(payload);
  if (!parsed.ok) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.issues ?? []) {
      const key = issue.path.join('.') || 'form';
      if (!fields[key]) fields[key] = issue.message;
    }
    throw new HttpError(422, 'Please correct the highlighted fields.', fields);
  }
  return parsed.value as T;
}

export interface Pagination {
  page: number;
  pageSize: number;
  offset: number;
}

export function readPagination(url: URL, defaultSize = 20, maxSize = 60): Pagination {
  const rawPage = Number(url.searchParams.get('page') ?? '1');
  const rawSize = Number(url.searchParams.get('pageSize') ?? String(defaultSize));
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.min(Math.floor(rawPage), 5000) : 1;
  const pageSize = Number.isFinite(rawSize) && rawSize >= 1 ? Math.min(Math.floor(rawSize), maxSize) : defaultSize;
  return { page, pageSize, offset: (page - 1) * pageSize };
}

export function uuid(): string {
  return crypto.randomUUID();
}

export function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

export function randomHex(bytes = 8): string {
  const buffer = crypto.getRandomValues(new Uint8Array(bytes));
  return [...buffer].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function slugify(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 80);
}

/** Cloudflare's connecting IP, or a stable placeholder in local development. */
export function clientIp(request: Request): string {
  return request.headers.get('CF-Connecting-IP') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
}
