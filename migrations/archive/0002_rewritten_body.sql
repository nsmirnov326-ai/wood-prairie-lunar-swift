ALTER TABLE archive_items ADD COLUMN IF NOT EXISTS rewritten_body TEXT;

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
