
-- Store the Cloudinary public ID for each hotel's logo.
-- Nullable because a hotel may not have uploaded a logo yet.

ALTER TABLE hotels
ADD COLUMN IF NOT EXISTS logo_public_id TEXT;
