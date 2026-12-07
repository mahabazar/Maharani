import test from 'node:test';
import assert from 'node:assert/strict';
import { detectImage, objectKeyFor, MAX_IMAGE_BYTES } from '../apps/api/src/lib/media.ts';
import { isSafeObjectKey, serveMedia } from '../apps/api/src/routes/media.ts';

const bytes = (...prefix: number[]): Uint8Array => {
  const buffer = new Uint8Array(16);
  buffer.set(prefix.slice(0, 16));
  return buffer;
};

const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0);
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const WEBP = bytes(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50);
const AVIF = bytes(0, 0, 0, 0, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66);

test('detects supported image signatures', () => {
  assert.equal(detectImage(JPEG)?.contentType, 'image/jpeg');
  assert.equal(detectImage(PNG)?.extension, 'png');
  assert.equal(detectImage(WEBP)?.contentType, 'image/webp');
  assert.equal(detectImage(AVIF)?.extension, 'avif');
});

test('rejects non-images and truncated payloads', () => {
  assert.equal(detectImage(bytes(0x3c, 0x3f, 0x78, 0x6d, 0x6c)), null, 'XML/SVG is rejected');
  assert.equal(detectImage(bytes(0x25, 0x50, 0x44, 0x46)), null, 'PDF is rejected');
  assert.equal(detectImage(new Uint8Array(4)), null, 'short payload is rejected');
  assert.equal(detectImage(new Uint8Array(0)), null);
});

test('an SVG pretending to be a JPEG is rejected by signature', () => {
  const svg = new TextEncoder().encode('<svg onload="alert(1)"></svg>');
  assert.equal(detectImage(svg), null);
});

test('object keys are random, namespaced and extension-typed', () => {
  const key = objectKeyFor('prod-123', 'webp', 'a1b2c3');
  assert.equal(key, 'products/prod-123/a1b2c3.webp');
  assert.notEqual(objectKeyFor('prod-123', 'webp', 'a1b2c3'), objectKeyFor('prod-123', 'webp', 'd4e5f6'));
  // Product ids with path characters cannot escape the namespace.
  assert.ok(!objectKeyFor('../../etc', 'png', 'aa').includes('..'));
});

test('only well-formed keys are servable', () => {
  assert.ok(isSafeObjectKey('products/abc/0123456789abcdef0123456789abcdef.jpg'));
  for (const bad of [
    'products/abc/../secret.png',
    'products/abc//double.png',
    'products/abc/no-extension',
    'products/abc/evil.svg',
    '/etc/passwd',
    'products/ABC/UPPER.PNG',
    'products/abc/short.png extra',
  ]) {
    assert.equal(isSafeObjectKey(bad), false, `${bad} must be rejected`);
  }
});

test('media route refuses traversal before touching storage', async () => {
  const env = { DB: {}, MEDIA: undefined } as never;
  const response = await serveMedia(new Request('https://shop.test/api/media/products/abc/../x.png'), env, 'products/abc/../x.png');
  assert.equal(response.status, 404);
});

test('media route reports an unconfigured bucket instead of 404', async () => {
  const env = { DB: {}, MEDIA: undefined } as never;
  const response = await serveMedia(new Request('https://shop.test/api/media/products/abc/0123.jpg'), env, 'products/abc/0123.jpg');
  assert.equal(response.status, 503);
  const payload = await response.json() as { code: string };
  assert.equal(payload.code, 'media_unconfigured');
});

test('media route serves only keys registered in D1', async () => {
  let getCalls = 0;
  const env = {
    DB: { prepare: () => ({ bind: () => ({ first: async () => null }) }) },
    MEDIA: { get: async () => { getCalls += 1; return null; } },
  } as never;
  const response = await serveMedia(new Request('https://shop.test/api/media/products/abc/0123.jpg'), env, 'products/abc/0123.jpg');
  assert.equal(response.status, 404);
  assert.equal(getCalls, 0, 'storage must not be queried for unregistered keys');
});

test('media route streams a registered object with immutable caching', async () => {
  const env = {
    DB: { prepare: () => ({ bind: () => ({ first: async () => ({ ok: 1 }) }) }) },
    MEDIA: {
      get: async () => ({
        body: new Blob([new Uint8Array([1, 2, 3])]).stream(),
        size: 3,
        httpEtag: '"abc"',
        httpMetadata: { contentType: 'image/jpeg' },
      }),
    },
  } as never;
  const response = await serveMedia(new Request('https://shop.test/api/media/products/abc/0123.jpg'), env, 'products/abc/0123.jpg');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/jpeg');
  assert.match(response.headers.get('cache-control') ?? '', /immutable/u);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
});

test('upload size ceiling is 2 MB', () => {
  assert.equal(MAX_IMAGE_BYTES, 2 * 1024 * 1024);
});
