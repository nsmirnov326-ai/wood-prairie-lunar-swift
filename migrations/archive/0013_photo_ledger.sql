ALTER TABLE archive_items ADD COLUMN IF NOT EXISTS image_clean_error TEXT;

CREATE INDEX IF NOT EXISTS archive_items_photo_ledger
  ON archive_items (published_at DESC NULLS LAST, id DESC)
  WHERE image_url IS NOT NULL;

CREATE INDEX IF NOT EXISTS archive_items_photo_state
  ON archive_items (image_clean_state)
  WHERE image_url IS NOT NULL;

CREATE INDEX IF NOT EXISTS archive_items_photo_show
  ON archive_items (image_show)
  WHERE image_url IS NOT NULL;
