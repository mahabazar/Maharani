/**
 * Image validation for uploads.
 *
 * A declared Content-Type is never trusted: the first bytes of the file must
 * match a known image signature, and the extension we store is derived from
 * that signature rather than from the filename. SVG is deliberately excluded —
 * it can carry script and would be served from our own origin.
 */
export interface DetectedImage {
  contentType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/avif';
  extension: 'jpg' | 'png' | 'webp' | 'avif';
}

/** 2 MB — enough for a 1600px product photo, small enough for D1/R2 hygiene. */
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

export function detectImage(bytes: Uint8Array): DetectedImage | null {
  if (bytes.length < 12) return null;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { contentType: 'image/jpeg', extension: 'jpg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
    return { contentType: 'image/png', extension: 'png' };
  }
  // RIFF....WEBP
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    return { contentType: 'image/webp', extension: 'webp' };
  }
  // ....ftyp{avif|avis}
  if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70
    && bytes[8] === 0x61 && bytes[9] === 0x76 && bytes[10] === 0x69 && bytes[11] === 0x66) {
    return { contentType: 'image/avif', extension: 'avif' };
  }
  return null;
}

/** Random, non-guessable, non-enumerable key tied to the product. */
export function objectKeyFor(productId: string, extension: string, randomHex: string): string {
  const safeProduct = productId.replace(/[^a-zA-Z0-9-]/gu, '').slice(0, 40);
  return `products/${safeProduct}/${randomHex}.${extension}`;
}
