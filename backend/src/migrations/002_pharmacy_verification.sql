-- Drop old check constraint first, update existing 'approved' statuses to 'verified', then add new check constraint
ALTER TABLE pharmacies DROP CONSTRAINT IF EXISTS pharmacies_status_check;

UPDATE pharmacies SET status = 'verified' WHERE status = 'approved';

ALTER TABLE pharmacies
  ADD CONSTRAINT pharmacies_status_check
  CHECK (status IN ('pending', 'verified', 'rejected', 'suspended'));

ALTER TABLE pharmacies
  ADD COLUMN IF NOT EXISTS licence_doc_path TEXT,
  ADD COLUMN IF NOT EXISTS shop_photo_path TEXT,
  ADD COLUMN IF NOT EXISTS photo_source VARCHAR(30) NOT NULL DEFAULT 'camera'
    CHECK (photo_source IN ('camera', 'gallery_upload')),
  ADD COLUMN IF NOT EXISTS exif_lat NUMERIC(9, 6),
  ADD COLUMN IF NOT EXISTS exif_lng NUMERIC(9, 6),
  ADD COLUMN IF NOT EXISTS exif_timestamp TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS has_exif BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS photo_gps_distance_m NUMERIC(10, 2),
  ADD COLUMN IF NOT EXISTS exif_flag VARCHAR(10) NOT NULL DEFAULT 'amber'
    CHECK (exif_flag IN ('green', 'amber', 'red')),
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
  ADD COLUMN IF NOT EXISTS verified_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;

-- Extend audit_log with explicit target and reason columns for verification decisions
ALTER TABLE audit_log
  ADD COLUMN IF NOT EXISTS target VARCHAR(150),
  ADD COLUMN IF NOT EXISTS reason TEXT;
