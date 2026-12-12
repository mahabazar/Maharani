'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { Icon } from './icon';
import { mediaUrl } from '../lib/format';

export interface ProductImageRow {
  id: string;
  objectKey: string;
  altText: string;
}

const MAX_BYTES = 2 * 1024 * 1024;
const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];

/**
 * Product image manager.
 *
 * Client-side checks (type + size) are a courtesy for the admin only — the
 * Worker re-validates the file signature, size and product ownership, so a
 * tampered request cannot bypass anything.
 */
export function ProductImages({ productId, images: initial }: { productId: string; images: ProductImageRow[] }) {
  const router = useRouter();
  const [images, setImages] = useState(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [unconfigured, setUnconfigured] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function upload(file: File) {
    setError('');
    setMessage('');
    if (!ACCEPTED.includes(file.type)) {
      setError('Choose a JPEG, PNG, WebP or AVIF image.');
      return;
    }
    if (file.size > MAX_BYTES) {
      setError('Images must be 2 MB or smaller. Resize the photo and try again.');
      return;
    }
    if (images.length >= 5) {
      setError('A product can have at most 5 images.');
      return;
    }

    setPending(true);
    try {
      const body = new FormData();
      body.set('file', file);
      body.set('altText', '');
      const response = await fetch(`/api/admin/products/${productId}/images`, {
        method: 'POST',
        credentials: 'same-origin',
        body,
      });
      const result = await response.json() as {
        id?: string; objectKey?: string; error?: string; code?: string; fields?: Record<string, string>;
      };
      if (!response.ok) {
        if (result.code === 'media_unconfigured') {
          setUnconfigured(true);
          setError('Image storage (R2) is not set up yet, so uploads are disabled. Everything else keeps working.');
          return;
        }
        setError(result.fields?.file ?? result.error ?? 'Upload failed. Please try again.');
        return;
      }
      setImages((current) => [...current, { id: result.id!, objectKey: result.objectKey!, altText: '' }]);
      setMessage('Image uploaded.');
      router.refresh();
    } catch {
      setError('Network problem — the image was not uploaded.');
    } finally {
      setPending(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  async function remove(image: ProductImageRow) {
    if (!window.confirm('Remove this image?')) return;
    setPending(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch(`/api/admin/products/${productId}/images/${image.id}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      if (!response.ok) {
        const result = await response.json() as { error?: string };
        throw new Error(result.error ?? 'Could not remove the image.');
      }
      setImages((current) => current.filter((entry) => entry.id !== image.id));
      setMessage('Image removed.');
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not remove the image.');
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="card card-pad">
      <div className="flex items-center justify-between" style={{ gap: 10, flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>Photos</h2>
        <span className="hint" style={{ margin: 0 }}>{images.length}/5 · JPEG, PNG, WebP, AVIF · max 2 MB</span>
      </div>

      <div aria-live="polite" style={{ marginTop: 8 }}>
        {error ? <p className="alert alert-error" style={{ margin: 0 }}><Icon name="alert" size={15} /><span>{error}</span></p> : null}
        {message ? <p className="alert alert-success" style={{ margin: 0 }}><Icon name="check-circle" size={15} /><span>{message}</span></p> : null}
      </div>

      {images.length > 0 ? (
        <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', marginTop: 12 }}>
          {images.map((image) => (
            <figure key={image.id} style={{ margin: 0, position: 'relative', border: '1px solid var(--line)', borderRadius: 10, overflow: 'hidden', background: '#f8fafc' }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={mediaUrl(image.objectKey) ?? ''}
                alt={image.altText || 'Product photo'}
                width={220}
                height={220}
                style={{ width: '100%', aspectRatio: '1/1', objectFit: 'cover', display: 'block' }}
              />
              <button
                type="button"
                onClick={() => void remove(image)}
                disabled={pending}
                className="btn btn-sm"
                style={{ position: 'absolute', top: 6, right: 6, background: 'rgb(255 255 255 / .92)', padding: '3px 6px' }}
                aria-label="Remove image"
              >
                <Icon name="trash" size={13} />
              </button>
            </figure>
          ))}
        </div>
      ) : (
        <p className="hint" style={{ marginTop: 10 }}>
          No photos yet. Products without a photo show a placeholder tile on the storefront.
        </p>
      )}

      <div style={{ marginTop: 12, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          ref={inputRef}
          id="product-image"
          type="file"
          accept={ACCEPTED.join(',')}
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void upload(file);
          }}
        />
        <label htmlFor="product-image" className={`btn btn-sm ${pending || unconfigured ? 'btn-light' : 'btn-dark'}`} aria-disabled={pending || unconfigured} style={{ cursor: pending || unconfigured ? 'not-allowed' : 'pointer' }}>
          {pending ? <span className="spinner spinner-dark" aria-hidden="true" /> : <Icon name="upload" size={14} />}
          {pending ? 'Uploading…' : 'Upload photo'}
        </label>
        {unconfigured ? (
          <span className="hint" style={{ margin: 0 }}>R2 bucket not created yet — uploads start working after the bucket is added.</span>
        ) : null}
      </div>
    </section>
  );
}
