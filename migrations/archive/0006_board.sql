CREATE TABLE IF NOT EXISTS classifieds (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  body TEXT NOT NULL,
  contact_kind TEXT NOT NULL,
  contact TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ad_slots (
  id TEXT PRIMARY KEY,
  slot TEXT NOT NULL,
  image_url TEXT NOT NULL,
  link TEXT NOT NULL DEFAULT '',
  starts_on DATE,
  ends_on DATE,
  active BOOLEAN NOT NULL DEFAULT TRUE
);
