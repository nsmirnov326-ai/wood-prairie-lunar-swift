/**
 * SQL архива, вшитый в серверный бандл.
 * Образ RelaxDev забирает только `.output`, каталога migrations там нет.
 * Файл `migrations/archive/0001_archive.sql` — та же строка для чтения людьми;
 * рантайм его не открывает.
 */
export type ArchiveMigration = { name: string; sql: string };

export const ARCHIVE_SQL_0001 = `-- Архив того, что уже прошло ленту. Оригиналы лежат здесь.
-- Пересказ DeepSeek пишется в rewritten_* и ещё раз читается из Redis (ключи krasno:*) при показе.

CREATE TABLE IF NOT EXISTS archive_items (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  source_title TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  lead TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  rewritten_title TEXT,
  rewritten_lead TEXT,
  rubric TEXT NOT NULL,
  published_at TIMESTAMPTZ,
  event_date DATE,
  event_time TEXT,
  venue TEXT,
  price TEXT,
  address TEXT,
  image_url TEXT,
  cluster_id TEXT,
  dedup_stage TEXT,
  dedup_score DOUBLE PRECISION,
  dedup_borderline BOOLEAN NOT NULL DEFAULT FALSE,
  also_reported JSONB NOT NULL DEFAULT '[]'::jsonb,
  outages JSONB NOT NULL DEFAULT '[]'::jsonb,
  afisha JSONB NOT NULL DEFAULT '[]'::jsonb,
  members JSONB NOT NULL DEFAULT '[]'::jsonb,
  fingerprint TEXT NOT NULL DEFAULT '',
  first_seen TIMESTAMPTZ NOT NULL,
  last_seen TIMESTAMPTZ NOT NULL,
  search_vector tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('russian', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('russian', coalesce(rewritten_title, '')), 'A') ||
    setweight(to_tsvector('russian', coalesce(lead, '')), 'B') ||
    setweight(to_tsvector('russian', coalesce(rewritten_lead, '')), 'B') ||
    setweight(to_tsvector('russian', coalesce(body, '')), 'C') ||
    setweight(to_tsvector('russian', coalesce(address, '')), 'B') ||
    setweight(to_tsvector('russian', coalesce(venue, '')), 'B')
  ) STORED
);

CREATE INDEX IF NOT EXISTS archive_items_published
  ON archive_items (published_at DESC NULLS LAST, id DESC);

CREATE INDEX IF NOT EXISTS archive_items_rubric_published
  ON archive_items (rubric, published_at DESC NULLS LAST, id DESC);

CREATE INDEX IF NOT EXISTS archive_items_search
  ON archive_items USING GIN (search_vector);
`;

export const ARCHIVE_SQL_0002 = `ALTER TABLE archive_items ADD COLUMN IF NOT EXISTS rewritten_body TEXT;

DROP INDEX IF EXISTS archive_items_search;
ALTER TABLE archive_items DROP COLUMN IF EXISTS search_vector;
ALTER TABLE archive_items ADD COLUMN search_vector tsvector GENERATED ALWAYS AS (
  setweight(to_tsvector('russian', coalesce(title, '')), 'A') ||
  setweight(to_tsvector('russian', coalesce(rewritten_title, '')), 'A') ||
  setweight(to_tsvector('russian', coalesce(lead, '')), 'B') ||
  setweight(to_tsvector('russian', coalesce(rewritten_lead, '')), 'B') ||
  setweight(to_tsvector('russian', coalesce(body, '')), 'C') ||
  setweight(to_tsvector('russian', coalesce(rewritten_body, '')), 'C') ||
  setweight(to_tsvector('russian', coalesce(address, '')), 'B') ||
  setweight(to_tsvector('russian', coalesce(venue, '')), 'B')
) STORED;

CREATE INDEX IF NOT EXISTS archive_items_search
  ON archive_items USING GIN (search_vector);
`;

export const ARCHIVE_SQL_0003 = `CREATE TABLE IF NOT EXISTS admin_deleted (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL DEFAULT '',
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
`;

export const ARCHIVE_SQL_0004 = `CREATE TABLE IF NOT EXISTS admin_overrides (
  id TEXT PRIMARY KEY,
  headline TEXT NOT NULL,
  lead TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'news',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS admin_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

export const ARCHIVE_SQL_0005 = `ALTER TABLE archive_items ADD COLUMN IF NOT EXISTS hidden_reason TEXT;
ALTER TABLE archive_items ADD COLUMN IF NOT EXISTS rewrite_attempts INTEGER NOT NULL DEFAULT 0;
`;

export const ARCHIVE_SQL_0006 = `CREATE TABLE IF NOT EXISTS classifieds (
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
`;

export const ARCHIVE_SQL_0007 = `ALTER TABLE archive_items ADD COLUMN IF NOT EXISTS image_original TEXT;
ALTER TABLE archive_items ADD COLUMN IF NOT EXISTS image_clean TEXT;
ALTER TABLE archive_items ADD COLUMN IF NOT EXISTS image_show TEXT NOT NULL DEFAULT 'clean';
ALTER TABLE archive_items ADD COLUMN IF NOT EXISTS image_clean_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE archive_items ADD COLUMN IF NOT EXISTS image_clean_state TEXT;
`;

export const ARCHIVE_SQL_0008 = `CREATE TABLE IF NOT EXISTS bus_routes (
  id TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
`;

export const ARCHIVE_SQL_0009 = `CREATE TABLE IF NOT EXISTS admin_media (
  id TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  bytes BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE admin_overrides ADD COLUMN IF NOT EXISTS image_url TEXT;
`;

export const ARCHIVE_SQL_0010 = `ALTER TABLE admin_overrides ADD COLUMN IF NOT EXISTS event_date TEXT;
ALTER TABLE admin_overrides ADD COLUMN IF NOT EXISTS event_time TEXT;
ALTER TABLE admin_overrides ADD COLUMN IF NOT EXISTS venue TEXT;
ALTER TABLE admin_overrides ADD COLUMN IF NOT EXISTS address TEXT;
ALTER TABLE admin_overrides ADD COLUMN IF NOT EXISTS price TEXT;
ALTER TABLE admin_overrides ADD COLUMN IF NOT EXISTS organizer_url TEXT;
ALTER TABLE admin_overrides ADD COLUMN IF NOT EXISTS zhkh_kind TEXT;
ALTER TABLE admin_overrides ADD COLUMN IF NOT EXISTS places TEXT;
`;

export const ARCHIVE_SQL_0011 = `ALTER TABLE classifieds ADD COLUMN IF NOT EXISTS title TEXT NOT NULL DEFAULT '';
ALTER TABLE classifieds ADD COLUMN IF NOT EXISTS price TEXT;
ALTER TABLE classifieds ADD COLUMN IF NOT EXISTS consent BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE classifieds ADD COLUMN IF NOT EXISTS hidden BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE classifieds ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS classifieds_created_at
  ON classifieds (created_at DESC);
`;

export const ARCHIVE_SQL_0012 = `CREATE TABLE IF NOT EXISTS ad_slots (
  id TEXT PRIMARY KEY,
  slot TEXT NOT NULL,
  image_url TEXT NOT NULL,
  link TEXT NOT NULL DEFAULT '',
  starts_on DATE,
  ends_on DATE,
  active BOOLEAN NOT NULL DEFAULT TRUE
);

ALTER TABLE ad_slots ADD COLUMN IF NOT EXISTS headline TEXT NOT NULL DEFAULT '';
ALTER TABLE ad_slots ADD COLUMN IF NOT EXISTS mark TEXT NOT NULL DEFAULT '';
ALTER TABLE ad_slots ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE ad_slots ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS ad_slots_slot_updated
  ON ad_slots (slot, updated_at DESC);
`;

export const ARCHIVE_SQL_0013 = `ALTER TABLE archive_items ADD COLUMN IF NOT EXISTS image_clean_error TEXT;

CREATE INDEX IF NOT EXISTS archive_items_photo_ledger
  ON archive_items (published_at DESC NULLS LAST, id DESC)
  WHERE image_url IS NOT NULL;

CREATE INDEX IF NOT EXISTS archive_items_photo_state
  ON archive_items (image_clean_state)
  WHERE image_url IS NOT NULL;

CREATE INDEX IF NOT EXISTS archive_items_photo_show
  ON archive_items (image_show)
  WHERE image_url IS NOT NULL;
`;

export const ARCHIVE_SQL_0014 = `CREATE TABLE IF NOT EXISTS city_status (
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
`;

export const ARCHIVE_SQL_0015 = `ALTER TABLE archive_items ADD COLUMN IF NOT EXISTS image_cleaned_at TIMESTAMPTZ;
ALTER TABLE archive_items ADD COLUMN IF NOT EXISTS image_clean_note TEXT;
`;

export const ARCHIVE_MIGRATIONS: ArchiveMigration[] = [
  { name: "0001_archive.sql", sql: ARCHIVE_SQL_0001 },
  { name: "0002_rewritten_body.sql", sql: ARCHIVE_SQL_0002 },
  { name: "0003_admin.sql", sql: ARCHIVE_SQL_0003 },
  { name: "0004_admin_edits.sql", sql: ARCHIVE_SQL_0004 },
  { name: "0005_feed_gate.sql", sql: ARCHIVE_SQL_0005 },
  { name: "0006_board.sql", sql: ARCHIVE_SQL_0006 },
  { name: "0007_photo_clean.sql", sql: ARCHIVE_SQL_0007 },
  { name: "0008_bus_routes.sql", sql: ARCHIVE_SQL_0008 },
  { name: "0009_admin_media.sql", sql: ARCHIVE_SQL_0009 },
  { name: "0010_admin_desk_fields.sql", sql: ARCHIVE_SQL_0010 },
  { name: "0011_classifieds_moderation.sql", sql: ARCHIVE_SQL_0011 },
  { name: "0012_admin_ads.sql", sql: ARCHIVE_SQL_0012 },
  { name: "0013_photo_ledger.sql", sql: ARCHIVE_SQL_0013 },
  { name: "0014_city_status.sql", sql: ARCHIVE_SQL_0014 },
  { name: "0015_photo_clean_meta.sql", sql: ARCHIVE_SQL_0015 },
];

/** Пустой список — ошибка в лог и исключение. Молча «миграции прошли» больше нельзя. */
export function archiveMigrationFiles(
  files: readonly ArchiveMigration[] = ARCHIVE_MIGRATIONS,
): ArchiveMigration[] {
  if (files.length === 0) {
    const message = "[archive] миграции не найдены: таблица archive_items не создана";
    console.error(message);
    throw new Error(message);
  }
  return [...files];
}
