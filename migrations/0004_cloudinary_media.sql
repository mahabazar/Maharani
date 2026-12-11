-- ---------------------------------------------------------------------------
-- 0004: Cloudinary media columns
--
-- Purely additive, as approved. `object_key` is unchanged and now holds the
-- Cloudinary public id; `secure_url` is the CDN delivery URL that the storefront
-- renders. Deliberately NO renames and NO drops, so this is safe to apply to a
-- database that already has data, and it cannot break the Cloudflare rollback.
--
-- Cloudinary is the only image storage provider: Turso stores metadata, public
-- IDs and URLs. No image bytes live in the database.
-- ---------------------------------------------------------------------------

-- Where the asset came from. Defaults to 'cloudinary' because that is the only
-- provider configured; the column exists so a future migration does not need
-- another ALTER.
ALTER TABLE product_images ADD COLUMN provider TEXT NOT NULL DEFAULT 'cloudinary'
  CHECK (provider IN ('cloudinary', 'r2'));

-- Public id, duplicated out of object_key for clarity at the query layer.
ALTER TABLE product_images ADD COLUMN public_id TEXT;
ALTER TABLE product_images ADD COLUMN secure_url TEXT;
ALTER TABLE product_images ADD COLUMN width INTEGER CHECK (width IS NULL OR width > 0);
ALTER TABLE product_images ADD COLUMN height INTEGER CHECK (height IS NULL OR height > 0);
ALTER TABLE product_images ADD COLUMN format TEXT;

CREATE INDEX idx_product_images_public ON product_images(public_id);

-- Same for the generic catalogue media table (categories, brands, banners).
ALTER TABLE catalog_media ADD COLUMN provider TEXT NOT NULL DEFAULT 'cloudinary'
  CHECK (provider IN ('cloudinary', 'r2'));
ALTER TABLE catalog_media ADD COLUMN public_id TEXT;
ALTER TABLE catalog_media ADD COLUMN secure_url TEXT;
ALTER TABLE catalog_media ADD COLUMN width INTEGER CHECK (width IS NULL OR width > 0);
ALTER TABLE catalog_media ADD COLUMN height INTEGER CHECK (height IS NULL OR height > 0);
ALTER TABLE catalog_media ADD COLUMN format TEXT;
ALTER TABLE catalog_media ADD COLUMN alt_text TEXT NOT NULL DEFAULT '';

CREATE INDEX idx_catalog_media_public ON catalog_media(public_id);
