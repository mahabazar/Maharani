/**
 * Cloudinary signed uploads and URL building.
 *
 * Security posture
 * ----------------
 * • The API secret never leaves the server. Uploads are signed here, in the API
 *   handler, and the browser only ever sends bytes to *our* endpoint — there is
 *   no unsigned client-side upload path and no API secret in any response.
 * • Only `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET`
 *   are read, and only from `env`. Errors never echo a credential: every failure
 *   message is constructed from the HTTP status and Cloudinary's `error.message`,
 *   which is scrubbed of anything resembling a secret.
 * • Public IDs are generated server-side and constrained to a safe charset, so a
 *   client can never choose a path or escape the folder.
 *
 * Signing (Cloudinary "signed upload")
 * -----------------------------------
 *   signature = sha1( sorted "k=v" pairs joined with "&" + api_secret )
 *   The signature is computed over every parameter sent *except* `file`,
 *   `api_key`, `resource_type` and `cloud_name`.
 *
 * Delivery
 * --------
 * Images are served from Cloudinary's CDN with `f_auto,q_auto` so the browser
 * gets AVIF/WebP and an appropriate quality without us storing derivatives.
 * Delivery URLs are public by design for catalogue media (approved decision).
 */

/** The three credentials, resolved from `env` only. */
export interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

/** Folders keep catalogue media separated by kind (approved requirement). */
export type MediaFolder = 'products' | 'categories' | 'brands' | 'banners';

const FOLDERS: readonly MediaFolder[] = ['products', 'categories', 'brands', 'banners'];

export function isMediaFolder(value: string): value is MediaFolder {
  return (FOLDERS as readonly string[]).includes(value);
}

/** Root folder so this account can host other projects safely. */
export const FOLDER_ROOT = 'maharani';

/**
 * Read credentials from the environment.
 * Returns `null` when the integration is not configured, so callers can answer
 * with `media_unconfigured` instead of throwing at startup.
 */
export function cloudinaryConfig(env: { CLOUDINARY_CLOUD_NAME?: string; CLOUDINARY_API_KEY?: string; CLOUDINARY_API_SECRET?: string }): CloudinaryConfig | null {
  const cloudName = (env.CLOUDINARY_CLOUD_NAME ?? '').trim();
  const apiKey = (env.CLOUDINARY_API_KEY ?? '').trim();
  const apiSecret = (env.CLOUDINARY_API_SECRET ?? '').trim();
  if (!cloudName || !apiKey || !apiSecret) return null;
  // A cloud name is a hostname label; anything else is a misconfiguration and
  // must be caught here rather than producing a malformed CDN URL.
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/u.test(cloudName)) return null;
  return { cloudName, apiKey, apiSecret };
}

/* -------------------------------------------------------------------------- */
/* signing                                                                    */
/* -------------------------------------------------------------------------- */

/** Parameters that are never part of the signature. */
const UNSIGNED = new Set(['file', 'api_key', 'resource_type', 'cloud_name', 'signature']);

/**
 * Cloudinary's signature: sha1 over sorted `k=v` pairs, then the secret.
 * Exported for tests; `toSign` is the parameter map that will be POSTed.
 */
export async function signParams(params: Record<string, string>, apiSecret: string): Promise<string> {
  const toSign = Object.keys(params)
    .filter((key) => !UNSIGNED.has(key) && params[key] !== '')
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&');
  const digest = await sha1Hex(`${toSign}${apiSecret}`);
  return digest;
}

async function sha1Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  // WebCrypto is available in Node 18+ and in Workers; no dependency needed.
  const digest = await crypto.subtle.digest('SHA-1', bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

/* -------------------------------------------------------------------------- */
/* public ids and delivery URLs                                               */
/* -------------------------------------------------------------------------- */

/**
 * Build a server-generated public id.
 * Only `[a-z0-9-]` in the entity part and lowercase hex in the leaf, so no
 * traversal, no spaces, no unicode, and no way to leave the folder.
 */
export function publicIdFor(folder: MediaFolder, entityId: string, randomHex: string, extension: string): string {
  const safeEntity = entityId.toLowerCase().replace(/[^a-z0-9-]/gu, '').slice(0, 40) || 'item';
  const safeLeaf = randomHex.toLowerCase().replace(/[^a-z0-9]/gu, '').slice(0, 40) || 'asset';
  const safeExtension = extension.toLowerCase().replace(/[^a-z0-9]/gu, '').slice(0, 5) || 'jpg';
  return `${FOLDER_ROOT}/${folder}/${safeEntity}/${safeLeaf}.${safeExtension}`;
}

/** Validate a public id read back from storage, before building a URL. */
export function isSafePublicId(publicId: string): boolean {
  return /^maharani\/(products|categories|brands|banners)\/[a-z0-9-]{1,64}\/[a-z0-9]{1,64}\.[a-z0-9]{1,5}$/u.test(publicId);
}

/**
 * Delivery URL with automatic format/quality. Deliberately builds the URL from
 * parts rather than trusting a stored URL, so a corrupt database row can never
 * point a page at a third-party host.
 */
export function deliveryUrl(cloudName: string, publicId: string, options: { width?: number; height?: number } = {}): string {
  if (!isSafePublicId(publicId)) throw new Error('Invalid Cloudinary public id.');
  const transforms = ['f_auto', 'q_auto'];
  if (options.width) transforms.push(`w_${Math.round(options.width)}`, 'c_fill');
  if (options.height) transforms.push(`h_${Math.round(options.height)}`);
  return `https://res.cloudinary.com/${cloudName}/image/upload/${transforms.join(',')}/${publicId}`;
}

/* -------------------------------------------------------------------------- */
/* upload                                                                     */
/* -------------------------------------------------------------------------- */

export interface UploadResult {
  publicId: string;
  secureUrl: string;
  width: number | null;
  height: number | null;
  format: string | null;
  bytes: number;
  resourceType: string;
}

export class CloudinaryError extends Error {
  /** HTTP status from Cloudinary, so callers can map to 422/502 without leaking detail. */
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'CloudinaryError';
    this.status = status;
  }
}

/**
 * Upload bytes to Cloudinary with a signed request.
 *
 * Uses `POST /v1_1/:cloud/image/upload` with `Content-Type: multipart/form-data`,
 * which Cloudinary accepts from a server (no browser CORS involvement).
 */
export async function uploadImage(
  config: CloudinaryConfig,
  input: { bytes: Uint8Array; contentType: string; folder: MediaFolder; entityId: string; randomHex: string; extension: string },
  fetchImpl: typeof fetch = fetch,
): Promise<UploadResult> {
  const publicId = publicIdFor(input.folder, input.entityId, input.randomHex, input.extension);

  const signedParams: Record<string, string> = {
    folder: `${FOLDER_ROOT}/${input.folder}`,
    public_id: publicId,
    // Overwrite must stay off: a collision must never silently replace an image.
    overwrite: 'false',
    // Server-side moderation is a paid add-on; validation happens before upload.
    invalidate: 'false',
  };
  const signature = await signParams(signedParams, config.apiSecret);

  const form = new FormData();
  // A Blob is needed because FormData only accepts Blob/string values.
  form.append('file', new Blob([input.bytes as unknown as BlobPart], { type: input.contentType }), `${input.randomHex}.${input.extension}`);
  for (const [key, value] of Object.entries(signedParams)) form.append(key, value);
  form.append('api_key', config.apiKey);
  form.append('signature', signature);

  let response: Response;
  try {
    response = await fetchImpl(`https://api.cloudinary.com/v1_1/${config.cloudName}/image/upload`, {
      method: 'POST',
      body: form,
    });
  } catch {
    // Never surface the underlying network error: it can contain the URL.
    throw new CloudinaryError('Could not reach the image service.', 502);
  }

  const text = await response.text();
  let payload: {
    public_id?: string;
    secure_url?: string;
    width?: number;
    height?: number;
    format?: string;
    bytes?: number;
    resource_type?: string;
    error?: { message?: string };
  };
  try {
    payload = JSON.parse(text) as typeof payload;
  } catch {
    throw new CloudinaryError('The image service returned an unreadable response.', 502);
  }

  if (!response.ok) {
    // Cloudinary's own message is safe to log, but never forward it verbatim to
    // the browser: it can include account and public-id internals.
    const detail = scrub(payload.error?.message ?? 'upload failed');
    throw new CloudinaryError(`Image upload rejected: ${detail}`, response.status >= 400 && response.status < 500 ? 422 : 502);
  }

  if (!payload.public_id || !payload.secure_url) {
    throw new CloudinaryError('The image service did not return an asset id.', 502);
  }

  return {
    publicId: payload.public_id,
    secureUrl: payload.secure_url,
    width: typeof payload.width === 'number' ? payload.width : null,
    height: typeof payload.height === 'number' ? payload.height : null,
    format: payload.format ?? null,
    bytes: typeof payload.bytes === 'number' ? payload.bytes : input.bytes.byteLength,
    resourceType: payload.resource_type ?? 'image',
  };
}

/**
 * Remove anything that could be a credential or a full URL from a message that
 * is about to be logged or returned.
 */
export function scrub(message: string): string {
  return message
    .replace(/[a-f0-9]{32,}/giu, '[redacted]')
    .replace(/https?:\/\/\S+/giu, '[url]')
    .replace(/(api[_-]?key|secret|token|signature)\s*[:=]\s*\S+/giu, '$1=[redacted]')
    .slice(0, 200);
}
