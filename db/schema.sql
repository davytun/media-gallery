-- BNJCC Media Gallery Database Schema (Neon PostgreSQL)
-- Idempotent migration script

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT,
  event_date DATE NOT NULL,
  cover_photo_id UUID,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  uploads_enabled BOOLEAN NOT NULL DEFAULT true,
  upload_deadline TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS photos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  original_filename TEXT NOT NULL,
  staging_key TEXT,
  high_quality_key TEXT,
  preview_key TEXT,
  thumbnail_key TEXT,
  mime_type TEXT NOT NULL,
  file_size BIGINT NOT NULL,
  width INTEGER,
  height INTEGER,
  status TEXT NOT NULL DEFAULT 'uploading' CHECK (
    status IN ('uploading', 'processing', 'approved', 'suspended', 'failed')
  ),
  uploaded_by TEXT,
  consent_at TIMESTAMPTZ,
  approved_at TIMESTAMPTZ,
  report_count INTEGER NOT NULL DEFAULT 0,
  last_reported_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS albums (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  description TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (event_id, slug)
);

-- Idempotent column & status migrations for existing databases
ALTER TABLE photos ADD COLUMN IF NOT EXISTS report_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE photos ADD COLUMN IF NOT EXISTS last_reported_at TIMESTAMPTZ;

-- Activity albums and capture-time metadata. Existing photographs are left
-- unassigned and without a capture time until explicitly classified.
ALTER TABLE photos ADD COLUMN IF NOT EXISTS album_id UUID;
ALTER TABLE photos ADD COLUMN IF NOT EXISTS captured_at TIMESTAMP WITHOUT TIME ZONE;
ALTER TABLE photos ADD COLUMN IF NOT EXISTS capture_time_source TEXT NOT NULL DEFAULT 'unknown';

UPDATE photos SET status = 'suspended', approved_at = NULL WHERE status = 'rejected';
UPDATE photos SET status = 'approved', approved_at = COALESCE(approved_at, NOW()) WHERE status = 'pending';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'photos_status_check'
  ) THEN
    ALTER TABLE photos DROP CONSTRAINT photos_status_check;
  END IF;
  ALTER TABLE photos
    ADD CONSTRAINT photos_status_check
    CHECK (status IN ('uploading', 'processing', 'approved', 'suspended', 'failed'));
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'photos_album_id_fkey'
  ) THEN
    ALTER TABLE photos
      ADD CONSTRAINT photos_album_id_fkey
      FOREIGN KEY (album_id)
      REFERENCES albums(id)
      ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'photos_capture_time_source_check'
  ) THEN
    ALTER TABLE photos
      ADD CONSTRAINT photos_capture_time_source_check
      CHECK (capture_time_source IN ('exif', 'manual', 'unknown'));
  END IF;
END $$;

-- Enforce that a photograph can only be assigned to an album from the same
-- event, even if a caller bypasses the service layer.
CREATE OR REPLACE FUNCTION enforce_photo_album_event()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.album_id IS NOT NULL THEN
    PERFORM 1
    FROM albums
    WHERE id = NEW.album_id
      AND event_id = NEW.event_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'album must belong to the same event as the photograph'
        USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'events_cover_photo_id_fkey'
  ) THEN
    ALTER TABLE events
      ADD CONSTRAINT events_cover_photo_id_fkey
      FOREIGN KEY (cover_photo_id)
      REFERENCES photos(id)
      ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_events_status_date
  ON events (status, event_date DESC);

CREATE INDEX IF NOT EXISTS idx_photos_event_id
  ON photos (event_id);

CREATE INDEX IF NOT EXISTS idx_photos_status
  ON photos (status);

CREATE INDEX IF NOT EXISTS idx_photos_created_at
  ON photos (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_photos_event_status_created
  ON photos (event_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_photos_album_id
  ON photos (album_id);

CREATE INDEX IF NOT EXISTS idx_photos_event_captured_at
  ON photos (event_id, captured_at);

-- Covers filtered pagination by album: album_id + status + created_at cursor
CREATE INDEX IF NOT EXISTS idx_photos_album_status_created
  ON photos (album_id, status, created_at DESC);

-- Covers upload rate-limit query: count recent uploads by uploaded_by per event
CREATE INDEX IF NOT EXISTS idx_photos_event_uploaded_by_created
  ON photos (event_id, uploaded_by, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_albums_event_sort
  ON albums (event_id, sort_order, name);

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_events_updated_at ON events;
CREATE TRIGGER trg_events_updated_at
  BEFORE UPDATE ON events
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_photos_updated_at ON photos;
CREATE TRIGGER trg_photos_updated_at
  BEFORE UPDATE ON photos
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_albums_updated_at ON albums;
CREATE TRIGGER trg_albums_updated_at
  BEFORE UPDATE ON albums
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_photos_album_event ON photos;
CREATE TRIGGER trg_photos_album_event
  BEFORE INSERT OR UPDATE OF album_id, event_id ON photos
  FOR EACH ROW
  EXECUTE FUNCTION enforce_photo_album_event();
