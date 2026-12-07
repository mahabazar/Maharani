/**
 * Admin product-image upload / delete.
 *
 * Security posture:
 *   • admin role already enforced by the router before this file runs;
 *   • same-origin (CSRF) check already enforced by guardMutation;
 *   • bytes are validated by signature, never by filename or browser MIME;
 *   • keys are generated server-side, so a client can never choose a path;
 *   • max 5 images per product and 2 MB per file.
 */
import type { Env } from '../types.ts';
import { fail, json, nowSeconds, uuid, HttpError } from '../http.ts';
import { writeAuditLog } from '../lib/audit.ts';
import type { Principal } from '../security/sessions.ts';
import { detectImage, MAX_IMAGE_BYTES, objectKeyFor } from '../lib/media.ts';

const MAX_IMAGES_PER_PRODUCT = 5;

function randomHex(length: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(Math.ceil(length / 2)));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('').slice(0, length);
}

/** POST /api/admin/products/:id/images — multipart form with a `file` field. */
export async function uploadProductImage(env: Env, principal: Principal, productId: string, request: Request): Promise<Response> {
  const bucket = env.MEDIA;
  if (!bucket) {
    return json({ error: 'Image storage is not configured yet.', code: 'media_unconfigured' }, 503);
  }

  const product = await env.DB.prepare('SELECT id FROM products WHERE id = ?').bind(productId).first<{ id: string }>();
  if (!product) return fail('Product not found.', 404);

  const count = await env.DB.prepare('SELECT COUNT(*) AS count FROM product_images WHERE product_id = ?')
    .bind(productId).first<{ count: number }>();
  if ((count?.count ?? 0) >= MAX_IMAGES_PER_PRODUCT) {
    return fail(`A product can have at most ${MAX_IMAGES_PER_PRODUCT} images.`, 422, { file: 'Remove an image first.' });
  }

  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().includes('multipart/form-data')) {
    throw new HttpError(415, 'Upload the image as multipart/form-data.');
  }
  const length = Number(request.headers.get('content-length') ?? '0');
  // Generous cap on the whole body (multipart overhead + 2 MB file).
  if (length > MAX_IMAGE_BYTES + 64 * 1024) {
    return fail('Image is too large. Maximum size is 2 MB.', 413, { file: 'Image must be 2 MB or smaller.' });
  }

  const form = await request.formData();
  const file = form.get('file');
  if (!(file instanceof File)) return fail('No image file was uploaded.', 422, { file: 'Choose an image file.' });

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength === 0) return fail('The uploaded file is empty.', 422, { file: 'Choose an image file.' });
  if (bytes.byteLength > MAX_IMAGE_BYTES) {
    return fail('Image is too large. Maximum size is 2 MB.', 413, { file: 'Image must be 2 MB or smaller.' });
  }

  const detected = detectImage(bytes);
  if (!detected) {
    return fail('Only JPEG, PNG, WebP or AVIF images are accepted.', 422, { file: 'Unsupported image format.' });
  }

  const key = objectKeyFor(productId, detected.extension, randomHex(24));
  await bucket.put(key, bytes, {
    httpMetadata: { contentType: detected.contentType, cacheControl: 'public, max-age=31536000, immutable' },
    customMetadata: { productId, uploadedBy: principal.id },
  });

  const now = nowSeconds();
  const id = uuid();
  try {
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO product_images (id, product_id, object_key, content_type, byte_size, alt_text, sort_order, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(id, productId, key, detected.contentType, bytes.byteLength, String(form.get('altText') ?? '').slice(0, 200), count?.count ?? 0, now),
      env.DB.prepare('INSERT INTO catalog_media (id, object_key, content_type, byte_size, created_at) VALUES (?, ?, ?, ?, ?)')
        .bind(uuid(), key, detected.contentType, bytes.byteLength, now),
    ]);
  } catch (error) {
    // Never leave an orphaned object behind if metadata could not be stored.
    await bucket.delete(key).catch(() => undefined);
    throw error;
  }

  await writeAuditLog(env, {
    actorUserId: principal.id, action: 'product.image_uploaded', entityType: 'product', entityId: productId,
    metadata: { key, bytes: bytes.byteLength, contentType: detected.contentType },
  });

  return json({ id, objectKey: key, contentType: detected.contentType, byteSize: bytes.byteLength, url: `/api/media/${key}` }, 201);
}

/** DELETE /api/admin/products/:id/images/:imageId */
export async function deleteProductImage(env: Env, principal: Principal, productId: string, imageId: string): Promise<Response> {
  const image = await env.DB.prepare('SELECT id, object_key FROM product_images WHERE id = ? AND product_id = ?')
    .bind(imageId, productId).first<{ id: string; object_key: string }>();
  if (!image) return fail('Image not found.', 404);

  await env.DB.batch([
    env.DB.prepare('DELETE FROM product_images WHERE id = ?').bind(imageId),
    env.DB.prepare('DELETE FROM catalog_media WHERE object_key = ?').bind(image.object_key),
  ]);
  // Object removal is best-effort: a leftover object is unreachable because the
  // media route only serves registered keys. Documented in docs/cloudflare-deploy.md.
  if (env.MEDIA) await env.MEDIA.delete(image.object_key).catch(() => undefined);

  await writeAuditLog(env, {
    actorUserId: principal.id, action: 'product.image_deleted', entityType: 'product', entityId: productId,
    metadata: { key: image.object_key },
  });
  return json({ ok: true });
}
