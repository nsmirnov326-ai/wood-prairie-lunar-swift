ALTER TABLE archive_items ADD COLUMN IF NOT EXISTS image_cleaned_at TIMESTAMPTZ;
ALTER TABLE archive_items ADD COLUMN IF NOT EXISTS image_clean_note TEXT;
