-- Rollback for the additive Phase 1 albums and capture-time migration.
-- Apply manually against the target database. Existing photographs and events
-- are not modified beyond dropping the new columns and album table.

DROP TRIGGER IF EXISTS trg_photos_album_event ON photos;
DROP FUNCTION IF EXISTS enforce_photo_album_event();

DROP TRIGGER IF EXISTS trg_albums_updated_at ON albums;
DROP INDEX IF EXISTS idx_albums_event_sort;
DROP INDEX IF EXISTS idx_photos_event_captured_at;
DROP INDEX IF EXISTS idx_photos_album_id;

ALTER TABLE photos DROP CONSTRAINT IF EXISTS photos_album_id_fkey;
ALTER TABLE photos DROP CONSTRAINT IF EXISTS photos_capture_time_source_check;

ALTER TABLE photos DROP COLUMN IF EXISTS capture_time_source;
ALTER TABLE photos DROP COLUMN IF EXISTS captured_at;
ALTER TABLE photos DROP COLUMN IF EXISTS album_id;

DROP TABLE IF EXISTS albums;
