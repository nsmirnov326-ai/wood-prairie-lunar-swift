CREATE TABLE IF NOT EXISTS city_status (
  id TEXT PRIMARY KEY,
  state TEXT NOT NULL DEFAULT 'unknown',
  line TEXT NOT NULL DEFAULT '',
  lines JSONB NOT NULL DEFAULT '[]'::jsonb,
  url TEXT,
  mode TEXT NOT NULL DEFAULT 'auto',
  pinned BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT NOT NULL DEFAULT 'auto',
  auto_state TEXT NOT NULL DEFAULT 'unknown',
  auto_line TEXT NOT NULL DEFAULT '',
  auto_lines JSONB NOT NULL DEFAULT '[]'::jsonb,
  auto_url TEXT,
  auto_updated_at TIMESTAMPTZ
);
