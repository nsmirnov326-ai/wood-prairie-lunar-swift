ALTER TABLE admin_overrides ADD COLUMN IF NOT EXISTS event_date TEXT;
ALTER TABLE admin_overrides ADD COLUMN IF NOT EXISTS event_time TEXT;
ALTER TABLE admin_overrides ADD COLUMN IF NOT EXISTS venue TEXT;
ALTER TABLE admin_overrides ADD COLUMN IF NOT EXISTS address TEXT;
ALTER TABLE admin_overrides ADD COLUMN IF NOT EXISTS price TEXT;
ALTER TABLE admin_overrides ADD COLUMN IF NOT EXISTS organizer_url TEXT;
ALTER TABLE admin_overrides ADD COLUMN IF NOT EXISTS zhkh_kind TEXT;
ALTER TABLE admin_overrides ADD COLUMN IF NOT EXISTS places TEXT;
