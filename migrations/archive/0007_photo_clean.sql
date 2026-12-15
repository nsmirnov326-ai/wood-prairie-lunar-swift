ALTER TABLE archive_items ADD COLUMN IF NOT EXISTS image_original TEXT;
ALTER TABLE archive_items ADD COLUMN IF NOT EXISTS image_clean TEXT;
ALTER TABLE archive_items ADD COLUMN IF NOT EXISTS image_show TEXT NOT NULL DEFAULT 'clean';
ALTER TABLE archive_items ADD COLUMN IF NOT EXISTS image_clean_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE archive_items ADD COLUMN IF NOT EXISTS image_clean_state TEXT;
