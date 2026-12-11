/**
 * Admin image upload / delete.
 *
 * Storage: Cloudinary (signed upload, server-side). Metadata: Turso.
 * The two are kept consistent explicitly:
 *
 *   1. product/count checks run first, so a rejected upload never touches storage;
 *   2. bytes are validated by signature *before* upload;
 *   3. on upload, Turso is written first and Cloudinary's asset is destroyed if
 *      that write fails — so a crash can leave a stray object but never a row
 *      pointing at nothing;
 *   4. on delete, the row is removed first and the asset deletion is attempted
 *      after; a leftover asset is unreachable because nothing references it.
 *
 * Security posture (unchanged from the R2 implementation):
 *   • admin role enforced by the router before this file runs;
 *   • same-origin (CSRF) check enforced by guardMutation;
 *   • bytes validated by signature, never by filename or browser MIME;
 *   • public ids generated server-side, so a client cannot choose a path;
 *   • max 5 images per product, 2 MB per file.
 */
import type { Env } from '../types.ts';
import { fail, json, nowSeconds, uuid, HttpError } from '../http.ts';
import { writeAuditLog } from '../lib/audit.ts';
import type { Principal } from '../security/sessions.ts';
import { detectImage, MAX_IMAGE_BYTES } from '../lib/media.ts';
import {
  cloudinaryConfig, deliveryUrl, uploadImage, CloudinaryError, scrub,
} from '../lib/cloudinary.ts';

const MAX_IMAGES_PER_PRODUCT = 5;

function randomHex(length: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(Math.ceil(length / 2)));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('').slice(0, length);
}

/** Cloudinary asset deletion. Best-effort: a failure must not roll back a row. */
async function destroyAsset(config: { cloudName: string; apiKey: string; apiSecret: string }, publicId: string): Promise<void> {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const params = { public_id: publicId, timestamp, invalidate: 'true' };
  const { signParams } = await import('../lib/cloudinary.ts');
  const signature = await signParams(params, config.apiSecret);
  const body = new URLSearchParams({ ...params, api_key: config.apiKey, signature });
  try {
    await fetch(`https://api.cloudinary.com/v1_1/${config.cloudName}/image/destroy`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
    });
  } catch {
    // Swallowed on purpose: see the ordering note at the top of this file.
  }
}

/** POST /api/admin/products/:id/images — multipart form with a `file` field. */
export async function uploadProductImage(env: Env, principal: Principal, productId: string, request: Request): Promise<Response> {
  const config = cloudinaryConfig(env);
  if (!config) {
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

  const altText = String(form.get('altText') ?? '').slice(0, 200);
  const random = randomHex(24);

  let uploaded;
  try {
    uploaded = await uploadImage(config, {
      bytes,
      contentType: detected.contentType,
      folder: 'products',
      entityId: productId,
      randomHex: random,
      extension: detected.extension,
    });
  } catch (error) {
    if (error instanceof CloudinaryError) {
      // `scrub` has already removed URLs/credentials from the message.
      return fail(`Image upload failed: ${scrub(error.message)}`, error.status === 422 ? 422 : 502, { file: 'Please try a different image.' });
    }
    return fail('Image upload failed. Please try again.', 502, { file: 'Upload failed.' });
  }

  const now = nowSeconds();
  const id = uuid();
  try {
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO product_images
          (id, product_id, object_key, content_type, byte_size, alt_text, sort_order, created_at,
           provider, public_id, secure_url, width, height, format)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'cloudinary', ?, ?, ?, ?, ?)`)
        .bind(id, productId, uploaded.publicId, detected.contentType, uploaded.bytes, altText, count?.count ?? 0, now,
          uploaded.publicId, uploaded.secureUrl, uploaded.width, uploaded.height, uploaded.format),
      env.DB.prepare(`INSERT INTO catalog_media
          (id, object_key, content_type, byte_size, created_at, provider, public_id, secure_url, width, height, format, alt_text)
        VALUES (?, ?, ?, ?, ?, 'cloudinary', ?, ?, ?, ?, ?, ?)`)
        .bind(uuid(), uploaded.publicId, detected.contentType, uploaded.bytes, now,
          uploaded.publicId, uploaded.secureUrl, uploaded.width, uploaded.height, uploaded.format, altText),
    ]);
  } catch (error) {
    // The row is what makes the asset reachable; without it, remove the asset.
    await destroyAsset(config, uploaded.publicId);
    throw error;
  }

  await writeAuditLog(env, {
    actorUserId: principal.id, action: 'product.image_uploaded', entityType: 'product', entityId: productId,
    // public id and sizes only — no URLs, no credentials.
    metadata: { publicId: uploaded.publicId, bytes: uploaded.bytes, contentType: detected.contentType },
  });

  return json({
    id,
    publicId: uploaded.publicId,
    url: uploaded.secureUrl,
    width: uploaded.width,
    height: uploaded.height,
    format: uploaded.format,
    contentType: detected.contentType,
    byteSize: uploaded.bytes,
  }, 201);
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

  // Best-effort and *after* the row is gone. A leftover asset is unreachable:
  // nothing in the database references it any more.
  const config = cloudinaryConfig(env);
  if (config) await destroyAsset(config, image.object_key);

  await writeAuditLog(env, {
    actorUserId: principal.id, action: 'product.image_deleted', entityType: 'product', entityId: productId,
    metadata: { publicId: image.object_key },
  });
  return json({ ok: true });
}

/** Helper for the catalogue layer: preview URLs from stored metadata. */
export function imagePreviewUrl(cloudName: string, publicId: string, width = 400): string | null {
  try {
    return deliveryUrl(cloudName, publicId, { width });
  } catch {
    return null;
  }
}
