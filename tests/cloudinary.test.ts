/**
 * Cloudinary integration tests.
 *
 * No network: `fetch` is stubbed, so these assert the exact signed request we
 * send and the exact metadata we persist — including the negative cases that
 * matter most, namely that no credential ever reaches a response, an error
 * message, or the database.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  signParams, publicIdFor, isSafePublicId, deliveryUrl, scrub, cloudinaryConfig, uploadImage, CloudinaryError,
} from '../apps/api/src/lib/cloudinary.ts';
import { uploadProductImage, deleteProductImage } from '../apps/api/src/routes/media-admin.ts';
import { productImages } from '../apps/api/src/lib/catalog.ts';
import { SqliteD1 } from './support/sqlite-d1.ts';
import type { Env } from '../apps/api/src/types.ts';
import type { Principal } from '../apps/api/src/security/sessions.ts';

const CONFIG = { cloudName: 'maharani-demo', apiKey: '123456789012345', apiSecret: 'super-secret-value-do-not-leak' };

const JPEG_BYTES = (() => {
  const buffer = new Uint8Array(64);
  buffer.set([0xff, 0xd8, 0xff, 0xe0], 0);
  return buffer;
})();

const PRINCIPAL = { id: 'u-admin', role: 'admin', sessionId: 's1' } as unknown as Principal;

function buildEnv(db: SqliteD1): Env {
  return {
    DB: db, APP_ENV: 'test', APP_ORIGIN: 'https://mart.test',
    CLOUDINARY_CLOUD_NAME: CONFIG.cloudName,
    CLOUDINARY_API_KEY: CONFIG.apiKey,
    CLOUDINARY_API_SECRET: CONFIG.apiSecret,
  };
}

function seedProduct(db: SqliteD1): void {
  const now = Math.floor(Date.now() / 1000);
  db.exec(`INSERT INTO products (id, sku, name, slug, description, mrp_paise, piece_price_paise,
      minimum_quantity, status, created_at, updated_at)
    VALUES ('p1', 'SKU-1', 'Rice', 'rice', '', 100, 90, 1, 'active', ${now}, ${now})`);
}

/** Build a multipart upload request carrying `bytes`. */
function uploadRequest(bytes: Uint8Array, altText = ''): Request {
  const form = new FormData();
  form.append('file', new Blob([bytes as unknown as BlobPart], { type: 'image/jpeg' }), 'photo.jpg');
  if (altText) form.append('altText', altText);
  return new Request('https://mart.test/api/admin/products/p1/images', { method: 'POST', body: form });
}

function okUploadResponse(publicId: string) {
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      public_id: publicId,
      secure_url: `https://res.cloudinary.com/maharani-demo/image/upload/v1/${publicId}`,
      width: 800,
      height: 600,
      format: 'jpg',
      bytes: 64,
      resource_type: 'image',
    }),
  } as Response;
}

/* -------------------------------------------------------------------------- */
/* configuration                                                              */
/* -------------------------------------------------------------------------- */

test('cloudinaryConfig: requires all three values', () => {
  assert.equal(cloudinaryConfig({}), null);
  assert.equal(cloudinaryConfig({ CLOUDINARY_CLOUD_NAME: 'x' }), null);
  assert.equal(cloudinaryConfig({ CLOUDINARY_CLOUD_NAME: 'x', CLOUDINARY_API_KEY: 'y' }), null);
  assert.deepEqual(
    cloudinaryConfig({ CLOUDINARY_CLOUD_NAME: 'maharani-demo', CLOUDINARY_API_KEY: 'k', CLOUDINARY_API_SECRET: 's' }),
    { cloudName: 'maharani-demo', apiKey: 'k', apiSecret: 's' },
  );
});

test('cloudinaryConfig: rejects a cloud name that is not a hostname label', () => {
  assert.equal(cloudinaryConfig({ CLOUDINARY_CLOUD_NAME: 'evil.com/x', CLOUDINARY_API_KEY: 'k', CLOUDINARY_API_SECRET: 's' }), null);
  assert.equal(cloudinaryConfig({ CLOUDINARY_CLOUD_NAME: 'UPPER', CLOUDINARY_API_KEY: 'k', CLOUDINARY_API_SECRET: 's' }), null);
});

/* -------------------------------------------------------------------------- */
/* signing                                                                    */
/* -------------------------------------------------------------------------- */

test('signParams: signs sorted params, excluding file/api_key/signature', async () => {
  const withNoise = await signParams({
    public_id: 'a', folder: 'b', api_key: 'should-be-excluded', signature: 'also-excluded', file: 'bytes', timestamp: '1700000000',
  }, 'secret');
  const minimal = await signParams({ public_id: 'a', folder: 'b', timestamp: '1700000000' }, 'secret');
  assert.equal(withNoise, minimal, 'unsigned parameters must not change the signature');
});

test('signParams: is a 40-char lowercase sha1 hex digest', async () => {
  const signature = await signParams({ public_id: 'a' }, 'secret');
  assert.match(signature, /^[0-9a-f]{40}$/u);
});

test('signParams: empty values are omitted, so they cannot alter the digest', async () => {
  const withEmpty = await signParams({ public_id: 'a', folder: '' }, 'secret');
  const withoutEmpty = await signParams({ public_id: 'a' }, 'secret');
  assert.equal(withEmpty, withoutEmpty);
});

test('signParams: the secret changes the signature', async () => {
  assert.notEqual(await signParams({ public_id: 'a' }, 'secret-1'), await signParams({ public_id: 'a' }, 'secret-2'));
});

/* -------------------------------------------------------------------------- */
/* public ids and URLs                                                        */
/* -------------------------------------------------------------------------- */

test('publicIdFor: builds a safe, per-folder path', () => {
  const id = publicIdFor('products', 'Prod-ABC-123', 'deadbeefcafe', 'jpg');
  assert.equal(id, 'maharani/products/prod-abc-123/deadbeefcafe.jpg');
  assert.equal(isSafePublicId(id), true);
});

test('publicIdFor: strips traversal and hostile characters', () => {
  const id = publicIdFor('products', '../../../etc/passwd', '../../x', 'jp/g');
  assert.equal(isSafePublicId(id), true);
  assert.doesNotMatch(id, /\.\./u);
  assert.match(id, /^maharani\/products\//u);
});

test('publicIdFor: every folder is kept separate', () => {
  for (const folder of ['products', 'categories', 'brands', 'banners'] as const) {
    const id = publicIdFor(folder, 'x', 'abc', 'png');
    assert.match(id, new RegExp(`^maharani/${folder}/`, 'u'));
  }
});

test('isSafePublicId: rejects foreign hosts, other roots and odd leaves', () => {
  assert.equal(isSafePublicId('maharani/products/a/b.jpg'), true);
  assert.equal(isSafePublicId('other-root/products/a/b.jpg'), false);
  assert.equal(isSafePublicId('http://evil.test/a.jpg'), false);
  assert.equal(isSafePublicId('maharani/products/a/../b.jpg'), false);
  assert.equal(isSafePublicId('maharani/unknown/a/b.jpg'), false);
});

test('deliveryUrl: uses the CDN with automatic format and quality', () => {
  const url = deliveryUrl('maharani-demo', 'maharani/products/a/b.jpg');
  assert.equal(url, 'https://res.cloudinary.com/maharani-demo/image/upload/f_auto,q_auto/maharani/products/a/b.jpg');
});

test('deliveryUrl: width adds a fill crop', () => {
  const url = deliveryUrl('maharani-demo', 'maharani/products/a/b.jpg', { width: 400 });
  assert.match(url, /w_400/u);
  assert.match(url, /c_fill/u);
});

test('deliveryUrl: refuses to build a URL for an unsafe public id', () => {
  assert.throws(() => deliveryUrl('maharani-demo', 'https://evil.test/a.jpg'));
});

/* -------------------------------------------------------------------------- */
/* error scrubbing                                                            */
/* -------------------------------------------------------------------------- */

test('scrub: removes secrets, URLs and long hex identifiers', () => {
  const message = scrub('failed for https://api.cloudinary.com/v1_1/x api_key=12345 secret=abcdef0123456789abcdef0123456789');
  assert.doesNotMatch(message, /https?:\/\//u);
  assert.doesNotMatch(message, /abcdef0123456789/u);
  assert.match(message, /\[redacted\]|\[url\]/u);
});

/* -------------------------------------------------------------------------- */
/* upload                                                                     */
/* -------------------------------------------------------------------------- */

test('uploadImage: sends a signed multipart form and parses the asset', async () => {
  let seenUrl = '';
  let seenBody: FormData | null = null;
  const fakeFetch = (async (url: string, init: RequestInit) => {
    seenUrl = url;
    seenBody = init.body as FormData;
    return okUploadResponse('maharani/products/p1/abc.jpg');
  }) as unknown as typeof fetch;

  const result = await uploadImage(CONFIG, {
    bytes: JPEG_BYTES, contentType: 'image/jpeg', folder: 'products', entityId: 'p1', randomHex: 'abc', extension: 'jpg',
  }, fakeFetch);

  assert.equal(seenUrl, 'https://api.cloudinary.com/v1_1/maharani-demo/image/upload');
  const body = seenBody as unknown as FormData;
  assert.ok(body instanceof FormData);
  assert.equal(body.get('api_key'), CONFIG.apiKey);
  assert.equal(typeof body.get('signature'), 'string');
  assert.equal((body.get('signature') as string).length, 40);
  assert.equal(body.get('folder'), 'maharani/products');
  assert.equal(body.has('file'), true);
  // The secret must never be sent as a form field.
  assert.equal(body.has('api_secret'), false);
  // No field may carry the secret under any name.
  let carriesSecret = false;
  body.forEach((value, key) => {
    if (String(value).includes(CONFIG.apiSecret) || key.includes('secret') && key !== 'signature') carriesSecret = true;
  });
  assert.equal(carriesSecret, false, 'the API secret must never be sent as a form field');

  assert.equal(result.publicId, 'maharani/products/p1/abc.jpg');
  assert.equal(result.width, 800);
  assert.equal(result.format, 'jpg');
});

test('uploadImage: a Cloudinary rejection becomes a safe CloudinaryError', async () => {
  const fakeFetch = (async () => ({
    ok: false,
    status: 400,
    text: async () => JSON.stringify({
      error: { message: 'Invalid Signature 123456789012345 for https://api.cloudinary.com/v1_1/x using secret abcdef0123456789abcdef0123456789' },
    }),
  })) as unknown as typeof fetch;

  await assert.rejects(
    () => uploadImage(CONFIG, { bytes: JPEG_BYTES, contentType: 'image/jpeg', folder: 'products', entityId: 'p1', randomHex: 'abc', extension: 'jpg' }, fakeFetch),
    (error: unknown) => {
      assert.ok(error instanceof CloudinaryError);
      assert.equal(error.status, 422);
      assert.doesNotMatch(error.message, /abcdef0123456789/u, 'a secret-looking value must be scrubbed');
      assert.doesNotMatch(error.message, /https?:\/\//u, 'URLs must be scrubbed');
      assert.doesNotMatch(error.message, new RegExp(CONFIG.apiSecret, 'u'));
      return true;
    },
  );
});

test('uploadImage: a network failure does not leak the endpoint', async () => {
  const fakeFetch = (async () => { throw new Error('connect ECONNREFUSED api.cloudinary.com'); }) as unknown as typeof fetch;
  await assert.rejects(
    () => uploadImage(CONFIG, { bytes: JPEG_BYTES, contentType: 'image/jpeg', folder: 'products', entityId: 'p1', randomHex: 'abc', extension: 'jpg' }, fakeFetch),
    (error: unknown) => error instanceof CloudinaryError && !/cloudinary\.com/u.test(error.message),
  );
});

/* -------------------------------------------------------------------------- */
/* upload route -> Turso persistence                                          */
/* -------------------------------------------------------------------------- */

test('upload route: stores public id, URL and dimensions in Turso', async (t) => {
  const db = SqliteD1.migrated();
  seedProduct(db);
  t.mock.method(globalThis, 'fetch', async () => okUploadResponse('maharani/products/p1/abc.jpg'));

  const response = await uploadProductImage(buildEnv(db), PRINCIPAL, 'p1', uploadRequest(JPEG_BYTES, 'Rice bag'));
  assert.equal(response.status, 201, await response.clone().text());

  const payload = await response.json() as { url: string; publicId: string; width: number; height: number };
  assert.match(payload.url, /^https:\/\/res\.cloudinary\.com\//u);
  assert.equal(payload.width, 800);

  const row = db.get<{ public_id: string; secure_url: string; width: number; height: number; format: string; alt_text: string; provider: string }>(
    'SELECT public_id, secure_url, width, height, format, alt_text, provider FROM product_images WHERE product_id = ?', 'p1',
  );
  assert.equal(row?.public_id, 'maharani/products/p1/abc.jpg');
  assert.match(row?.secure_url ?? '', /^https:\/\/res\.cloudinary\.com\//u);
  assert.equal(row?.width, 800);
  assert.equal(row?.height, 600);
  assert.equal(row?.format, 'jpg');
  assert.equal(row?.alt_text, 'Rice bag');
  assert.equal(row?.provider, 'cloudinary');

  const media = db.get<{ public_id: string }>('SELECT public_id FROM catalog_media LIMIT 1');
  assert.equal(media?.public_id, 'maharani/products/p1/abc.jpg');

  // The API response must not contain any credential.
  const raw = JSON.stringify(payload);
  assert.equal(raw.includes(CONFIG.apiSecret), false);
  assert.equal(raw.includes(CONFIG.apiKey), false);
});

test('upload route: the catalogue layer returns the CDN URL', async (t) => {
  const db = SqliteD1.migrated();
  seedProduct(db);
  t.mock.method(globalThis, 'fetch', async () => okUploadResponse('maharani/products/p1/abc.jpg'));
  await uploadProductImage(buildEnv(db), PRINCIPAL, 'p1', uploadRequest(JPEG_BYTES));

  const images = await productImages(buildEnv(db), 'p1');
  assert.equal(images.length, 1);
  assert.match(images[0].url ?? '', /^https:\/\/res\.cloudinary\.com\//u);
  assert.equal(images[0].width, 800);
});

test('upload route: reports media_unconfigured when credentials are missing', async () => {
  const db = SqliteD1.migrated();
  seedProduct(db);
  const env: Env = { DB: db, APP_ENV: 'test', APP_ORIGIN: 'https://mart.test' };
  const response = await uploadProductImage(env, PRINCIPAL, 'p1', uploadRequest(JPEG_BYTES));
  assert.equal(response.status, 503);
  assert.equal((await response.json() as { code: string }).code, 'media_unconfigured');
});

test('upload route: rejects a non-image before contacting Cloudinary', async (t) => {
  const db = SqliteD1.migrated();
  seedProduct(db);
  const spy = t.mock.method(globalThis, 'fetch', async () => { throw new Error('must not be called'); });
  const response = await uploadProductImage(buildEnv(db), PRINCIPAL, 'p1', uploadRequest(new Uint8Array(32)));
  assert.equal(response.status, 422);
  assert.equal(spy.mock.callCount(), 0, 'storage must not be touched for invalid bytes');
});

test('upload route: enforces the 5-image limit', async (t) => {
  const db = SqliteD1.migrated();
  seedProduct(db);
  // Real Cloudinary derives a unique public id per upload; the stub must too,
  // otherwise the UNIQUE constraint, not the limit, would be what we test.
  let uploads = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    uploads += 1;
    return okUploadResponse(`maharani/products/p1/upload-${uploads}.jpg`);
  });
  const env = buildEnv(db);
  for (let index = 0; index < 5; index += 1) {
    const response = await uploadProductImage(env, PRINCIPAL, 'p1', uploadRequest(JPEG_BYTES));
    assert.equal(response.status, 201);
  }
  const sixth = await uploadProductImage(env, PRINCIPAL, 'p1', uploadRequest(JPEG_BYTES));
  assert.equal(sixth.status, 422);
});

test('upload route: a failed metadata write destroys the orphaned asset', async (t) => {
  const db = SqliteD1.migrated();
  seedProduct(db);
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    calls.push(String(url));
    if (String(url).includes('/image/destroy')) return { ok: true, status: 200, text: async () => '{"result":"ok"}' } as Response;
    return okUploadResponse('maharani/products/p1/abc.jpg');
  });
  // Force the Turso write to fail after a successful upload.
  t.mock.method(db, 'batch', async () => { throw new Error('duplicate key'); });

  await assert.rejects(() => uploadProductImage(buildEnv(db), PRINCIPAL, 'p1', uploadRequest(JPEG_BYTES)));
  assert.ok(calls.some((url) => url.includes('/image/destroy')), 'the uploaded asset must be cleaned up');
});

/* -------------------------------------------------------------------------- */
/* delete                                                                     */
/* -------------------------------------------------------------------------- */

test('delete route: removes the rows and destroys the asset', async (t) => {
  const db = SqliteD1.migrated();
  seedProduct(db);
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    calls.push(String(url));
    if (String(url).includes('/image/destroy')) return { ok: true, status: 200, text: async () => '{"result":"ok"}' } as Response;
    return okUploadResponse('maharani/products/p1/abc.jpg');
  });
  const env = buildEnv(db);
  const created = await (await uploadProductImage(env, PRINCIPAL, 'p1', uploadRequest(JPEG_BYTES))).json() as { id: string };

  const response = await deleteProductImage(env, PRINCIPAL, 'p1', created.id);
  assert.equal(response.status, 200);
  assert.equal(db.get('SELECT id FROM product_images WHERE id = ?', created.id), null);
  assert.equal(db.get('SELECT id FROM catalog_media WHERE public_id = ?', 'maharani/products/p1/abc.jpg'), null);
  assert.ok(calls.some((url) => url.includes('/image/destroy')));
});

test('delete route: deleting a missing image is a 404 and touches nothing', async () => {
  const db = SqliteD1.migrated();
  seedProduct(db);
  const response = await deleteProductImage(buildEnv(db), PRINCIPAL, 'p1', 'nope');
  assert.equal(response.status, 404);
});
