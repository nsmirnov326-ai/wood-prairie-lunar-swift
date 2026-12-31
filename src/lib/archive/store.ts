import pg from "pg";
import { extractSlugHash } from "./slug.ts";
import { isCommercialAd } from "../ads.ts";
import { digestPassed, kraftyouBotPost, type CityDigest, type CityItem, type PassedPost } from "../city-feed.ts";
import { readEnv } from "../env.server.ts";
import { rewriteCutoffIso, type ArchiveRewriteState } from "../llm/freshness.ts";
import { emptySnapshot, resultsStore, type LlmSnapshot, type StoredItem } from "../llm/results.ts";
import {
  asKind,
  cardsFromRows,
  latestAfishaDate,
  rowsFromPosts,
  type ArchiveCard,
  type ArchiveInput,
  type StoredArchiveRow,
} from "./map.ts";
import { archiveMigrationFiles } from "./migrations.ts";
import {
  headlineOptions,
  parseArchiveQuery,
  parseSearchQuery,
  rubricKinds,
  searchPlan,
  type ArchiveQuery,
} from "./query.ts";

const LOCK_A = 7482;
const LOCK_B = 1;
const PAGE_SIZE = 20;

const COLUMNS = `
  id, source, source_title, url, title, lead, body,
  rewritten_title, rewritten_lead, rewritten_body, rubric, published_at,
  to_char(event_date, 'YYYY-MM-DD') AS event_date,
  event_time, venue, price, address, image_url,
  cluster_id, dedup_stage, dedup_score, dedup_borderline,
  also_reported, outages, afisha, members, fingerprint,
  first_seen, last_seen, image_clean, image_show, image_clean_state
`;

export type ListResult = {
  enabled: boolean;
  unavailable: boolean;
  items: ArchiveCard[];
  total: number;
  page: number;
  pages: number;
  months: string[];
  rubric: string;
  month: string;
};

export type SearchResult = {
  enabled: boolean;
  unavailable: boolean;
  query: string;
  items: ArchiveCard[];
};

export type ItemResult = {
  enabled: boolean;
  unavailable: boolean;
  item: ArchiveCard | null;
};

export type MigrateResult = {
  applied: string[];
  trgm: boolean;
};

const emptyList = (query: ArchiveQuery, enabled: boolean, unavailable: boolean): ListResult => ({
  enabled,
  unavailable,
  items: [],
  total: 0,
  page: query.page,
  pages: 1,
  months: [],
  rubric: query.rubric,
  month: query.month,
});

export function archiveConfigured(source: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(readEnv("DATABASE_URL", source));
}

async function readSnapshot(now: number): Promise<LlmSnapshot> {
  try {
    return await Promise.resolve(resultsStore().read(now));
  } catch {
    return emptySnapshot();
  }
}

export const ARCHIVE_UPSERT_SQL = `
INSERT INTO archive_items (
  id, source, source_title, url, title, lead, body,
  rewritten_title, rewritten_lead, rewritten_body, rubric, published_at,
  event_date, event_time, venue, price, address, image_url,
  cluster_id, dedup_stage, dedup_score, dedup_borderline,
  also_reported, outages, afisha, members, fingerprint,
  first_seen, last_seen, image_clean_state
) VALUES (
  $1, $2, $3, $4, $5, $6, $7,
  $8, $9, $10, $11, $12,
  $13, $14, $15, $16, $17, $18,
  $19, $20, $21, $22,
  $23::jsonb, $24::jsonb, $25::jsonb, $26::jsonb, $27,
  $28, $29, $30
)
ON CONFLICT (id) DO UPDATE SET
  source = EXCLUDED.source,
  source_title = EXCLUDED.source_title,
  url = CASE
    WHEN archive_items.id IN (SELECT id FROM admin_overrides) THEN archive_items.url
    ELSE EXCLUDED.url
  END,
  title = CASE
    WHEN archive_items.source = 'krasno' OR archive_items.id IN (SELECT id FROM admin_overrides) THEN archive_items.title
    ELSE EXCLUDED.title
  END,
  lead = CASE
    WHEN archive_items.source = 'krasno' OR archive_items.id IN (SELECT id FROM admin_overrides) THEN archive_items.lead
    ELSE EXCLUDED.lead
  END,
  body = CASE
    WHEN archive_items.source = 'krasno' OR archive_items.id IN (SELECT id FROM admin_overrides) THEN archive_items.body
    ELSE EXCLUDED.body
  END,
  rewritten_title = CASE
    WHEN archive_items.id IN (SELECT id FROM admin_overrides) THEN archive_items.rewritten_title
    ELSE COALESCE(EXCLUDED.rewritten_title, archive_items.rewritten_title)
  END,
  rewritten_lead = CASE
    WHEN archive_items.id IN (SELECT id FROM admin_overrides) THEN archive_items.rewritten_lead
    ELSE COALESCE(EXCLUDED.rewritten_lead, archive_items.rewritten_lead)
  END,
  rewritten_body = CASE
    WHEN archive_items.id IN (SELECT id FROM admin_overrides) THEN archive_items.rewritten_body
    ELSE COALESCE(EXCLUDED.rewritten_body, archive_items.rewritten_body)
  END,
  rubric = archive_items.rubric,
  published_at = COALESCE(EXCLUDED.published_at, archive_items.published_at),
  event_date = CASE
    WHEN archive_items.id IN (SELECT id FROM admin_overrides) THEN archive_items.event_date
    ELSE COALESCE(archive_items.event_date, EXCLUDED.event_date)
  END,
  event_time = CASE
    WHEN archive_items.id IN (SELECT id FROM admin_overrides) THEN archive_items.event_time
    ELSE COALESCE(EXCLUDED.event_time, archive_items.event_time)
  END,
  venue = CASE
    WHEN archive_items.id IN (SELECT id FROM admin_overrides) THEN archive_items.venue
    ELSE COALESCE(EXCLUDED.venue, archive_items.venue)
  END,
  price = CASE
    WHEN archive_items.id IN (SELECT id FROM admin_overrides) THEN archive_items.price
    ELSE COALESCE(EXCLUDED.price, archive_items.price)
  END,
  address = CASE
    WHEN archive_items.id IN (SELECT id FROM admin_overrides) THEN archive_items.address
    ELSE COALESCE(EXCLUDED.address, archive_items.address)
  END,
  image_url = CASE
    WHEN archive_items.id IN (SELECT id FROM admin_overrides) THEN archive_items.image_url
    ELSE COALESCE(EXCLUDED.image_url, archive_items.image_url)
  END,
  cluster_id = EXCLUDED.cluster_id,
  dedup_stage = EXCLUDED.dedup_stage,
  dedup_score = EXCLUDED.dedup_score,
  dedup_borderline = EXCLUDED.dedup_borderline,
  also_reported = CASE
    WHEN EXCLUDED.also_reported = '[]'::jsonb THEN archive_items.also_reported
    ELSE EXCLUDED.also_reported
  END,
  outages = CASE
    WHEN archive_items.id IN (SELECT id FROM admin_overrides) THEN archive_items.outages
    WHEN EXCLUDED.outages = '[]'::jsonb THEN archive_items.outages
    ELSE EXCLUDED.outages
  END,
  afisha = CASE WHEN EXCLUDED.afisha = '[]'::jsonb THEN archive_items.afisha ELSE EXCLUDED.afisha END,
  members = CASE WHEN EXCLUDED.members = '[]'::jsonb THEN archive_items.members ELSE EXCLUDED.members END,
  fingerprint = EXCLUDED.fingerprint,
  first_seen = LEAST(archive_items.first_seen, EXCLUDED.first_seen),
  last_seen = GREATEST(archive_items.last_seen, EXCLUDED.last_seen),
  image_clean_state = CASE
    WHEN archive_items.image_clean_state = 'none' AND EXCLUDED.image_url IS NOT NULL AND COALESCE(archive_items.hidden_reason, '') = '' THEN 'pending'
    ELSE archive_items.image_clean_state
  END
`;

function valuesOf(row: ArchiveInput): unknown[] {
  return [
    row.id,
    row.source,
    row.sourceTitle,
    row.url,
    row.title,
    row.lead,
    row.body,
    row.rewrittenTitle,
    row.rewrittenLead,
    row.rewrittenBody,
    row.rubric,
    row.publishedAt,
    row.eventDate,
    row.eventTime,
    row.venue,
    row.price,
    row.address,
    row.imageUrl,
    row.clusterId,
    row.dedupStage,
    row.dedupScore,
    row.dedupBorderline,
    JSON.stringify(row.alsoReported),
    JSON.stringify(row.outages),
    JSON.stringify(row.afisha),
    JSON.stringify(row.members),
    row.fingerprint,
    row.firstSeen,
    row.lastSeen,
    row.imageUrl ? "pending" : "none",
  ];
}

export type ArchiveHandle = {
  url: string;
  migrate(): Promise<MigrateResult>;
  version(): Promise<string>;
  upsertPosts(posts: PassedPost[], now?: number, snapshot?: LlmSnapshot): Promise<number>;
  upsertDigest(digest: CityDigest, now?: number): Promise<number>;
  importIfEmpty(digest: CityDigest | null, now?: number): Promise<number>;
  count(): Promise<number>;
  publicRows(limit?: number): Promise<StoredArchiveRow[]>;
  rewriteQueue(limit?: number, now?: number): Promise<import("../city-feed.ts").CityItem[]>;
  rewriteItem(id: string): Promise<import("../city-feed.ts").CityItem | null>;
  rewriteStates(ids: readonly string[]): Promise<ArchiveRewriteState[]>;
  resetRewriteAttempts(id: string): Promise<void>;
  savePosterSplit(input: {
    parentId: string;
    id: string;
    date: string;
    time: string | null;
    venue: string | null;
    price: string | null;
    title: string;
    text: string;
  }): Promise<void>;
  queueCounts(): Promise<{ pending: number; failed: number }>;
  list(input?: unknown, now?: number, snapshot?: LlmSnapshot): Promise<ListResult>;
  search(input?: unknown, now?: number, snapshot?: LlmSnapshot): Promise<SearchResult>;
  get(id: string, now?: number, snapshot?: LlmSnapshot): Promise<ArchiveCard | null>;
  isHidden(id: string): Promise<boolean>;
  syncRewrites(snapshot: LlmSnapshot, now?: number): Promise<void>;
  setTrgm(on: boolean): Promise<void>;
  dropSchema(): Promise<void>;
  close(): Promise<void>;
};

export function createArchiveStore(connectionString: string): ArchiveHandle {
  const pool = new pg.Pool({
    connectionString,
    max: 4,
    connectionTimeoutMillis: 8_000,
    statement_timeout: 8_000,
    query_timeout: 8_000,
  });
  pool.on("error", (error: Error) => {
    console.error(`[archive] pool: ${error.message}`);
  });

  let ready: Promise<MigrateResult> | null = null;
  let trgm = false;

  async function migrate(): Promise<MigrateResult> {
    const files = archiveMigrationFiles();
    const client = await pool.connect();
    const applied: string[] = [];
    try {
      await client.query("SELECT pg_advisory_lock($1, $2)", [LOCK_A, LOCK_B]);
      await client.query(
        `CREATE TABLE IF NOT EXISTS archive_migrations (
          name TEXT PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`,
      );
      const done = new Set(
        (await client.query<{ name: string }>("SELECT name FROM archive_migrations")).rows.map(
          (row) => row.name,
        ),
      );
      for (const file of files) {
        if (done.has(file.name)) continue;
        try {
          await client.query("BEGIN");
          await client.query(file.sql);
          await client.query("INSERT INTO archive_migrations (name) VALUES ($1)", [file.name]);
          await client.query("COMMIT");
        } catch (error) {
          try {
            await client.query("ROLLBACK");
          } catch {
            // Соединение уже оборвалось — наружу уходит исходная ошибка.
          }
          throw error;
        }
        applied.push(file.name);
      }
      trgm = await ensureTrgm(client);
      await backfillAfishaDates(client);
      await purgeExpiredAfisha(client, Date.now());
      return { applied, trgm };
    } finally {
      try {
        await client.query("SELECT pg_advisory_unlock($1, $2)", [LOCK_A, LOCK_B]);
      } catch {
        // Замок сессии отпустится вместе с соединением.
      }
      client.release();
    }
  }

  async function backfillAfishaDates(client: pg.PoolClient): Promise<void> {
    const rows = await client.query<{ id: string; posted: Date | null; text: string }>(
      `SELECT id,
              COALESCE(published_at, first_seen) AS posted,
              concat_ws(E'\\n', title, lead, body, rewritten_title, rewritten_lead, rewritten_body) AS text
       FROM archive_items
       WHERE rubric = 'afisha' AND event_date IS NULL`,
    );
    for (const row of rows.rows) {
      const posted = row.posted instanceof Date ? row.posted.toISOString() : null;
      const date = latestAfishaDate(row.text, posted);
      if (!date) continue;
      await client.query(
        `UPDATE archive_items SET event_date = $2::date WHERE id = $1 AND event_date IS NULL AND rubric = 'afisha'`,
        [row.id, date],
      );
    }
  }

  async function purgeExpiredAfisha(client: pg.PoolClient, now: number): Promise<void> {
    const { moscowYmd } = await import("../afisha-window.ts");
    const today = moscowYmd(now);
    const gone = await client.query<{ id: string }>(
      `DELETE FROM archive_items AS a
       WHERE a.rubric = 'afisha' AND a.event_date IS NOT NULL AND a.event_date < $1::date
         AND NOT EXISTS (
           SELECT 1 FROM admin_overrides o
           WHERE o.id = a.id AND o.category NOT IN ('afisha', 'афиша')
         )
       RETURNING a.id`,
      [today],
    );
    const ids = gone.rows.map((row) => row.id);
    if (!ids.length) return;
    await client.query(`DELETE FROM admin_overrides WHERE id = ANY($1::text[])`, [ids]);
  }

  function ensure(): Promise<MigrateResult> {
    if (!ready) {
      ready = migrate().catch((error: unknown) => {
        ready = null;
        throw error;
      });
    }
    return ready;
  }


type AlsoItem = { source: string; url: string; title: string; publishedAt: string };

function mergeAlsoReported(existingRaw: unknown, additions: AlsoItem[], excludeUrl: string): AlsoItem[] {
  const norm = (u: string) => u.trim().replace(/\/+$/, "").toLowerCase();
  const skip = norm(excludeUrl);
  const out: AlsoItem[] = [];
  const seenUrls = new Set<string>();
  const seenSources = new Set<string>();
  const push = (item: AlsoItem) => {
    const u = norm(item.url || "");
    const src = (item.source || "").trim().toLowerCase();
    if (!item.source?.trim()) return;
    if (u && u === skip) return;
    if (u && seenUrls.has(u)) return;
    if (!u && src && seenSources.has(src)) return;
    if (u) seenUrls.add(u);
    if (src) seenSources.add(src);
    out.push(item);
  };
  if (Array.isArray(existingRaw)) {
    for (const entry of existingRaw) {
      if (!entry || typeof entry !== "object") continue;
      const e = entry as Record<string, unknown>;
      push({
        source: String(e.source ?? ""),
        url: String(e.url ?? ""),
        title: String(e.title ?? ""),
        publishedAt: String(e.publishedAt ?? ""),
      });
    }
  }
  for (const add of additions) push(add);
  return out;
}

  async function upsertPosts(
    posts: PassedPost[],
    now = Date.now(),
    snapshot?: LlmSnapshot,
  ): Promise<number> {
    await ensure();
    const incoming = rowsFromPosts(posts, now, snapshot ?? (await readSnapshot(now)));
    const blocked = await pool.query<{ id: string; url: string }>("SELECT id, url FROM admin_deleted");
    const blockedIds = new Set(blocked.rows.map((row) => row.id));
    const blockedUrls = new Set(blocked.rows.map((row) => row.url).filter(Boolean));
    const rows = incoming.filter((row) => !blockedIds.has(row.id) && !(row.url && blockedUrls.has(row.url)));
    const client = await pool.connect();
    try {
      if (rows.length) {
        await client.query("BEGIN");
        for (const row of rows) {
          const alsoUrls = (row.alsoReported ?? []).map((item) => item.url).filter(Boolean);
          if (alsoUrls.length) {
            const selfState = await client.query<{ published: boolean }>(
              `SELECT (
                 source = 'krasno'
                 OR id IN (SELECT id FROM admin_overrides)
                 OR COALESCE(rewritten_body, '') <> ''
               ) AS published
               FROM archive_items WHERE id = $1`,
              [row.id],
            );
            const selfPublished = Boolean(selfState.rows[0]?.published);
            if (!selfPublished) {
              const existingPub = await client.query<{ id: string; url: string; also_reported: unknown }>(
                `SELECT id, url, also_reported FROM archive_items
                 WHERE url = ANY($1::text[])
                   AND id <> $2
                   AND id NOT IN (SELECT id FROM admin_deleted)
                   AND COALESCE(hidden_reason, '') = ''
                   AND (
                     source = 'krasno'
                     OR id IN (SELECT id FROM admin_overrides)
                     OR COALESCE(rewritten_body, '') <> ''
                   )
                 ORDER BY published_at ASC NULLS LAST, id ASC
                 LIMIT 1`,
                [alsoUrls, row.id],
              );
              const keeper = existingPub.rows[0];
              if (keeper) {
                const additions: AlsoItem[] = [
                  {
                    source: row.sourceTitle,
                    url: row.url,
                    title: row.title,
                    publishedAt: row.publishedAt ?? new Date(now).toISOString(),
                  },
                  ...(row.alsoReported ?? []),
                ];
                const merged = mergeAlsoReported(keeper.also_reported, additions, keeper.url);
                await client.query(
                  `UPDATE archive_items SET also_reported = $2::jsonb WHERE id = $1`,
                  [keeper.id, JSON.stringify(merged)],
                );
                await client.query(ARCHIVE_UPSERT_SQL, valuesOf(row));
                await client.query(
                  `UPDATE archive_items
                   SET hidden_reason = 'duplicate',
                       image_clean_state = CASE WHEN image_clean_state = 'pending' THEN 'none' ELSE image_clean_state END
                   WHERE id = $1
                     AND source <> 'krasno'
                     AND id NOT IN (SELECT id FROM admin_overrides)
                     AND COALESCE(rewritten_body, '') = ''
                     AND COALESCE(hidden_reason, '') <> 'admin'`,
                  [row.id],
                );
                continue;
              }
            }
          }
          await client.query(ARCHIVE_UPSERT_SQL, valuesOf(row));
          if (alsoUrls.length) {
            await client.query(
              `UPDATE archive_items
               SET hidden_reason = 'duplicate',
                   image_clean_state = CASE WHEN image_clean_state = 'pending' THEN 'none' ELSE image_clean_state END
               WHERE url = ANY($1::text[])
                 AND id <> $2
                 AND source <> 'krasno'
                 AND id NOT IN (SELECT id FROM admin_overrides)
                 AND COALESCE(hidden_reason, '') = ''`,
              [alsoUrls, row.id],
            );
          }
        }
        await client.query("COMMIT");
      }
      await backfillAfishaDates(client);
      await purgeExpiredAfisha(client, now);
      return rows.length;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Как и в миграции: важна первая ошибка.
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async function count(): Promise<number> {
    await ensure();
    const result = await pool.query<{ n: number }>("SELECT count(*)::int AS n FROM archive_items");
    return result.rows[0]?.n ?? 0;
  }

  async function list(
    input?: unknown,
    now = Date.now(),
    snapshot?: LlmSnapshot,
  ): Promise<ListResult> {
    const query = parseArchiveQuery(input);
    await ensure();
    const shot = snapshot ?? (await readSnapshot(now));
    await applyLiveRubrics(shot);
    const kinds = rubricKinds(query.rubric);
    const where = `
      WHERE ($1::text[] IS NULL OR rubric = ANY($1::text[]))
        AND (
          $2::text IS NULL
          OR to_char(published_at AT TIME ZONE 'Europe/Moscow', 'YYYY-MM') = $2
        )
        AND id NOT IN (SELECT id FROM admin_deleted)
        AND COALESCE(hidden_reason, '') = ''
    `;
    const params = [kinds, query.month || null];
    const totalResult = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM archive_items ${where}`,
      params,
    );
    const total = totalResult.rows[0]?.n ?? 0;
    const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const page = Math.min(query.page, pages);
    const offset = (page - 1) * PAGE_SIZE;
    const rows = await pool.query<StoredArchiveRow>(
      `SELECT ${COLUMNS} FROM archive_items ${where}
       ORDER BY published_at DESC NULLS LAST, id DESC
       LIMIT ${PAGE_SIZE} OFFSET ${offset}`,
      params,
    );
    const months = await pool.query<{ month: string }>(
      `SELECT to_char(published_at AT TIME ZONE 'Europe/Moscow', 'YYYY-MM') AS month
       FROM archive_items
       WHERE published_at IS NOT NULL
       GROUP BY 1
       ORDER BY 1 DESC`,
    );
    const cards = cardsFromRows(
      rows.rows.filter((row) => !isCommercialAd(`${row.title}\n${row.body}`)),
      shot,
      now,
    );
    await rememberRubrics(rows.rows, cards);
    const shown = query.rubric ? cards.filter((card) => card.section === query.rubric) : cards;
    return {
      enabled: true,
      unavailable: false,
      items: shown,
      total: Math.max(0, total - (cards.length - shown.length)),
      page,
      pages,
      months: months.rows.map((row) => row.month).filter(Boolean),
      rubric: query.rubric,
      month: query.month,
    };
  }

  async function applyLiveRubrics(snapshot: LlmSnapshot): Promise<void> {
    const rows = Object.values(snapshot.items).filter(
      (item) => item.fallback === "ok" && item.category && item.category !== "other",
    );
    if (!rows.length) return;
    await pool.query(
      `UPDATE archive_items AS a
       SET rubric = CASE
         WHEN v.category IN ('news', 'объявления') THEN 'news'
         WHEN v.category = 'афиша' THEN 'afisha'
         WHEN v.category = 'транспорт' THEN CASE WHEN a.rubric IN ('road', 'transport') THEN a.rubric ELSE 'transport' END
         WHEN v.category = 'жкх' THEN CASE WHEN a.rubric IN ('water', 'power') THEN a.rubric ELSE 'water' END
         ELSE a.rubric
       END
       FROM unnest($1::text[], $2::text[]) AS v(id, category)
       WHERE a.id = v.id
         AND a.id NOT IN (SELECT id FROM admin_overrides)`,
      [rows.map((item) => item.id), rows.map((item) => item.category)],
    );
  }

  async function rememberRubrics(rows: StoredArchiveRow[], cards: ArchiveCard[]): Promise<void> {
    const live = new Map(cards.map((card) => [card.id, card.rubric]));
    for (const row of rows) {
      const next = live.get(row.id);
      if (!next || next === row.rubric) continue;
      await pool.query(
        `UPDATE archive_items SET rubric = $2
         WHERE id = $1 AND id NOT IN (SELECT id FROM admin_overrides)`,
        [row.id, next],
      );
      row.rubric = next;
    }
  }

  async function search(
    input?: unknown,
    now = Date.now(),
    snapshot?: LlmSnapshot,
  ): Promise<SearchResult> {
    const query = parseSearchQuery(input);
    await ensure();
    if (!query) return { enabled: true, unavailable: false, query, items: [] };
    const shot = snapshot ?? (await readSnapshot(now));
    await applyLiveRubrics(shot);
    const plan = searchPlan(query);
    const combined = `concat_ws(' ', title, rewritten_title, lead, rewritten_lead, body, rewritten_body, address, venue)`;
    const stemGuard = `
      AND (
        cardinality($3::text[]) = 0
        OR NOT EXISTS (
          SELECT 1 FROM unnest($3::text[]) AS stem(value)
          WHERE ${combined} !~* ('(^|[^а-яёa-z0-9])' || stem.value)
        )
      )`;
    let found: { rows: StoredArchiveRow[] };
    try {
      found = await pool.query<StoredArchiveRow>(
        `SELECT ${COLUMNS},
           CASE WHEN $1 <> '' THEN ts_headline('russian', coalesce(rewritten_title, title), to_tsquery('russian', $1), $4) ELSE NULL END AS title_hl,
           CASE WHEN $1 <> '' THEN ts_headline('russian', coalesce(rewritten_lead, lead, ''), to_tsquery('russian', $1), $4) ELSE NULL END AS lead_hl,
           CASE WHEN $1 <> '' THEN ts_headline('russian', body, to_tsquery('russian', $1), $4) ELSE NULL END AS body_hl,
           (
             CASE WHEN $1 <> '' THEN ts_rank_cd(search_vector, to_tsquery('russian', $1)) ELSE 0 END
             + 0.2 / (1 + EXTRACT(EPOCH FROM (now() - COALESCE(published_at, first_seen))) / 86400.0)
           ) AS score
         FROM archive_items
         WHERE (
           ($1 <> '' AND search_vector @@ to_tsquery('russian', $1))
           OR (
             cardinality($2::text[]) > 0
             AND ${combined} ILIKE ALL ($2::text[])
           )
         )
         ${stemGuard}
         AND id NOT IN (SELECT id FROM admin_deleted)
         AND COALESCE(hidden_reason, '') = ''
         ORDER BY score DESC, published_at DESC NULLS LAST, id DESC
         LIMIT 20`,
        [plan.prefix, plan.likes, plan.stems, headlineOptions()],
      );
    } catch {
      found = { rows: [] };
    }
    if (!found.rows.length && trgm && plan.stems.length) {
      try {
        found = await pool.query<StoredArchiveRow>(
          `SELECT ${COLUMNS},
             greatest(
               word_similarity($4, title),
               word_similarity($4, coalesce(rewritten_title, '')),
               word_similarity($4, body),
               word_similarity($4, coalesce(address, '')),
               word_similarity($4, coalesce(venue, ''))
             ) AS sim
           FROM archive_items
           WHERE greatest(
               word_similarity($4, title),
               word_similarity($4, coalesce(rewritten_title, '')),
               word_similarity($4, body),
               word_similarity($4, coalesce(address, '')),
               word_similarity($4, coalesce(venue, ''))
             ) > 0.6
           ${stemGuard}
           AND id NOT IN (SELECT id FROM admin_deleted)
           AND COALESCE(hidden_reason, '') = ''
           ORDER BY sim DESC, published_at DESC NULLS LAST, id DESC
           LIMIT 20`,
          [plan.prefix, plan.likes, plan.stems, query],
        );
      } catch {
        trgm = false;
        found = { rows: [] };
      }
    }
    const visible = found.rows.filter((row) => !isCommercialAd(`${row.title}\n${row.body}`));
    const cards = cardsFromRows(visible, shot, now, visible.some((row) => row.title_hl) ? "fts" : "trigram", query);
    await rememberRubrics(found.rows, cards);
    return { enabled: true, unavailable: false, query, items: cards };
  }

  async function get(
    id: string,
    now = Date.now(),
    snapshot?: LlmSnapshot,
  ): Promise<ArchiveCard | null> {
    await ensure();
    const hash = extractSlugHash(id);
    const result = await pool.query<StoredArchiveRow>(
      `SELECT ${COLUMNS} FROM archive_items
       WHERE (id = $1 OR ($2::text IS NOT NULL AND left(md5(id), 8) = $2))
         AND id NOT IN (SELECT id FROM admin_deleted)
         AND COALESCE(hidden_reason, '') = ''
       ORDER BY (id = $1) DESC
       LIMIT 1`,
      [id, hash],
    );
    const row = result.rows[0];
    if (!row || isCommercialAd(`${row.title}\n${row.body}`)) return null;
    const shot = snapshot ?? (await readSnapshot(now));
    return cardsFromRows([row], shot, now)[0] ?? null;
  }

  async function isHidden(id: string): Promise<boolean> {
    if (!id) return false;
    await ensure();
    const hash = extractSlugHash(id);
    const result = await pool.query<{ hidden: boolean }>(
      `SELECT COALESCE(hidden_reason, '') <> '' AS hidden
       FROM archive_items
       WHERE (id = $1 OR ($2::text IS NOT NULL AND left(md5(id), 8) = $2))
         AND id NOT IN (SELECT id FROM admin_deleted)
       ORDER BY (id = $1) DESC
       LIMIT 1`,
      [id, hash],
    );
    return Boolean(result.rows[0]?.hidden);
  }

  const PUBLIC_WHERE = ARCHIVE_PUBLIC_WHERE;

  async function publicRows(limit = 400): Promise<StoredArchiveRow[]> {
    await ensure();
    const result = await pool.query<StoredArchiveRow>(
      `SELECT ${COLUMNS} FROM archive_items
       WHERE ${PUBLIC_WHERE}
       ORDER BY published_at DESC NULLS LAST, id DESC
       LIMIT ${Math.max(1, Math.min(limit, 500))}`,
    );
    return result.rows.filter((row) => !isCommercialAd(`${row.title}\n${row.body}`));
  }

  async function savePosterSplit(input: {
    parentId: string;
    id: string;
    date: string;
    time: string | null;
    venue: string | null;
    price: string | null;
    title: string;
    text: string;
  }): Promise<void> {
    await ensure();
    await pool.query(
      `INSERT INTO archive_items (
         id, source, source_title, url, title, lead, body, rubric, published_at,
         event_date, event_time, venue, price, image_url, fingerprint, first_seen, last_seen, image_clean_state
       )
       SELECT $2, source, source_title, url, $3, lead, $4, 'afisha', published_at,
              $5::date, $6, $7, $8, image_url, $2, first_seen, last_seen, image_clean_state
       FROM archive_items
       WHERE id = $1
         AND id NOT IN (SELECT id FROM admin_deleted)
         AND id NOT IN (SELECT id FROM admin_overrides)
         AND $2 NOT IN (SELECT id FROM admin_deleted)
       ON CONFLICT (id) DO NOTHING`,
      [input.parentId, input.id, input.title, input.text, input.date, input.time, input.venue, input.price],
    );
    await pool.query(
      `UPDATE archive_items SET event_date = $2::date, rubric = 'afisha'
       WHERE id = $1 AND event_date IS NULL
         AND id NOT IN (SELECT id FROM admin_overrides)`,
      [input.parentId, input.date],
    );
  }

  type RewriteRow = {
    id: string;
    source: string;
    source_title: string;
    url: string;
    title: string;
    lead: string;
    body: string;
    rubric: string;
    published_at: Date | null;
    first_seen: Date | null;
    image_url: string | null;
  };

  function rewriteCityItem(row: RewriteRow): CityItem {
    const at = row.published_at
      ? new Date(row.published_at).toISOString()
      : row.first_seen
        ? new Date(row.first_seen).toISOString()
        : new Date().toISOString();
    return {
      id: row.id,
      at,
      text: row.body,
      url: row.url,
      source: row.source,
      sourceTitle: row.source_title,
      image: row.image_url,
      forwardedFrom: null,
      kind: asKind(row.rubric),
      title: row.title,
      lead: row.lead,
      fingerprint: row.id,
      alsoReported: [],
      dedup: { clusterId: row.id, stage: "none" as const, score: 1, borderline: false },
    };
  }

  async function rewriteQueue(limit = 40, now = Date.now()): Promise<CityItem[]> {
    await ensure();
    const cutoff = rewriteCutoffIso(now);
    const result = await pool.query<RewriteRow>(
      `${REWRITE_QUEUE_SELECT}
       WHERE ${REWRITE_QUEUE_BASE}
         AND (
           first_seen >= $1::timestamptz
           OR COALESCE(published_at, first_seen) >= $1::timestamptz
         )
       ORDER BY published_at DESC NULLS LAST, id DESC
       LIMIT ${Math.max(1, Math.min(limit, 80))}`,
      [cutoff],
    );
    return result.rows.filter((row) => !kraftyouBotPost(row.source, row.title, row.body)).map(rewriteCityItem);
  }

  async function rewriteItem(id: string): Promise<CityItem | null> {
    await ensure();
    const result = await pool.query<RewriteRow>(
      `${REWRITE_QUEUE_SELECT}
       WHERE id = $1
         AND source <> 'krasno'
         AND COALESCE(hidden_reason, '') = ''
         AND id NOT IN (SELECT id FROM admin_deleted)
         AND id NOT IN (SELECT id FROM admin_overrides)`,
      [id],
    );
    const row = result.rows[0];
    if (!row || kraftyouBotPost(row.source, row.title, row.body)) return null;
    return rewriteCityItem(row);
  }

  async function resetRewriteAttempts(id: string): Promise<void> {
    await ensure();
    await pool.query(
      `UPDATE archive_items
       SET rewrite_attempts = 0,
           hidden_reason = CASE WHEN hidden_reason = 'failed' OR hidden_reason LIKE 'failed:%' THEN NULL ELSE hidden_reason END
       WHERE id = $1
         AND id NOT IN (SELECT id FROM admin_deleted)
         AND id NOT IN (SELECT id FROM admin_overrides)
         AND source <> 'krasno'
         AND COALESCE(hidden_reason, '') <> 'admin'`,
      [id],
    );
  }

  async function rewriteStates(ids: readonly string[]): Promise<ArchiveRewriteState[]> {
    if (!ids.length) return [];
    await ensure();
    const result = await pool.query<ArchiveRewriteState>(
      `SELECT id, rewritten_title, rewritten_lead, rewritten_body, hidden_reason, rewrite_attempts
       FROM archive_items
       WHERE id = ANY($1::text[])`,
      [ids],
    );
    return result.rows;
  }

  async function queueCounts(): Promise<{ pending: number; failed: number }> {
    await ensure();
    const result = await pool.query<{ pending: number; failed: number }>(
      `SELECT
         count(*) FILTER (
           WHERE source <> 'krasno'
             AND COALESCE(rewritten_body, '') = ''
             AND COALESCE(hidden_reason, '') = ''
             AND rewrite_attempts < 3
             AND id NOT IN (SELECT id FROM admin_deleted)
             AND id NOT IN (SELECT id FROM admin_overrides)
         )::int AS pending,
         count(*) FILTER (
           WHERE (hidden_reason = 'failed' OR hidden_reason LIKE 'failed:%')
              OR (rewrite_attempts >= 3 AND COALESCE(rewritten_body, '') = '')
         )::int AS failed
       FROM archive_items`,
    );
    return result.rows[0] ?? { pending: 0, failed: 0 };
  }

  async function syncRewrites(snapshot: LlmSnapshot): Promise<void> {
    await ensure();
    const entries = Object.values(snapshot.items).filter(
      (item): item is StoredItem =>
        item.fallback === "ok" &&
        (item.verdict === "hide" || Boolean(item.headline?.trim() || item.lead?.trim() || item.body?.trim())),
    );
    const failures = Object.values(snapshot.items).filter((item) => item.fallback === "invalid");
    if (!entries.length && !failures.length) return;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      for (const item of entries) {
        await client.query(
          SYNC_REWRITE_OK_SQL,
          [
            item.id,
            item.headline?.trim() ?? "",
            item.lead?.trim() ?? "",
            item.category ?? "",
            item.body?.trim() ?? "",
            item.verdict,
            item.reason ?? "",
          ],
        );
      }
      const failCode = (raw: string | null | undefined): string => {
        const t = (raw ?? "").toLowerCase();
        if (t.includes("verbatim") || t.includes("похож")) return "failed:verbatim";
        if (t.includes("truncat") || t.includes("оборв")) return "failed:truncated";
        if (t.includes("timeout") || t.includes("abort")) return "failed:timeout";
        if (t.includes("triage")) return "failed:triage";
        if (t.includes("invalid") || t.includes("json") || t.includes("schema")) return "failed:invalid";
        return "failed";
      };
      for (const item of failures) {
        await client.query(SYNC_REWRITE_FAIL_SQL, [item.id, item.attempts ?? 0, failCode(item.lastError)]);
      }
      await client.query("COMMIT");
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Редактура уже сохранена в Redis. Архив догонит на следующем обходе.
      }
      throw error;
    } finally {
      client.release();
    }
  }

  return {
    url: connectionString,
    migrate,
    async version() {
      const result = await pool.query<{ version: string }>("SELECT version()");
      return result.rows[0]?.version ?? "";
    },
    upsertPosts,
    async upsertDigest(digest, now = Date.now()) {
      return upsertPosts(digestPassed(digest), now);
    },
    async importIfEmpty(digest, now = Date.now()) {
      if (!digest) return 0;
      if ((await count()) > 0) return 0;
      return upsertPosts(digestPassed(digest), now);
    },
    count,
    publicRows,
    rewriteQueue,
    rewriteItem,
    rewriteStates,
    resetRewriteAttempts,
    savePosterSplit,
    queueCounts,
    list,
    search,
    get,
    isHidden,
    async syncRewrites(snapshot) {
      await syncRewrites(snapshot);
    },
    async setTrgm(on: boolean) {
      await ensure();
      trgm = on;
      await pool.query(
        `INSERT INTO archive_meta (key, value) VALUES ('trgm', $1)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [on ? "on" : "off"],
      );
    },
    async dropSchema() {
      ready = null;
      trgm = false;
      await pool.query("DROP TABLE IF EXISTS archive_items, archive_migrations, archive_meta CASCADE");
    },
    async close() {
      await pool.end();
    },
  };
}

async function ensureTrgm(client: pg.PoolClient): Promise<boolean> {
  await client.query(
    `CREATE TABLE IF NOT EXISTS archive_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )`,
  );
  const remember = async (on: boolean) => {
    await client.query(
      `INSERT INTO archive_meta (key, value) VALUES ('trgm', $1)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [on ? "on" : "off"],
    );
  };
  try {
    await client.query("CREATE EXTENSION IF NOT EXISTS pg_trgm");
  } catch {
    try {
      await remember(false);
    } catch {
      // Мета-таблица появится со следующей попыткой.
    }
    return false;
  }
  for (const sql of [
    `CREATE INDEX IF NOT EXISTS archive_items_trgm_title
     ON archive_items USING GIN (title gin_trgm_ops)`,
    `CREATE INDEX IF NOT EXISTS archive_items_trgm_body
     ON archive_items USING GIN (body gin_trgm_ops)`,
    `CREATE INDEX IF NOT EXISTS archive_items_trgm_address
     ON archive_items USING GIN (address gin_trgm_ops)`,
  ]) {
    try {
      await client.query(sql);
    } catch {
      // Индекс необязателен: поиск по триграммам работает и без него.
    }
  }
  try {
    await remember(true);
  } catch {
    // Флаг только для людей. Поиск смотрит на результат CREATE EXTENSION.
  }
  return true;
}

let shared: ArchiveHandle | null = null;
let sharedUrl: string | undefined;

export function sharedStore(): ArchiveHandle | null {
  const url = readEnv("DATABASE_URL");
  if (!url) return null;
  if (shared && sharedUrl === url) return shared;
  shared = createArchiveStore(url);
  sharedUrl = url;
  return shared;
}

export async function persistCityDigest(digest: CityDigest, now = Date.now()): Promise<number> {
  const store = sharedStore();
  if (!store) return 0;
  try {
    return await store.upsertDigest(digest, now);
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    console.error(`[archive] запись не удалась: ${message}`);
    return 0;
  }
}

export async function savePosterSplit(input: {
  parentId: string;
  id: string;
  date: string;
  time: string | null;
  venue: string | null;
  price: string | null;
  title: string;
  text: string;
}): Promise<void> {
  const store = sharedStore();
  if (!store) return;
  try {
    await store.savePosterSplit(input);
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    console.error(`[archive] афиша: ${message}`);
  }
}

export const REWRITE_QUEUE_SELECT = `SELECT id, source, source_title, url, title, lead, body, rubric, published_at, first_seen, image_url
       FROM archive_items`;

export const REWRITE_QUEUE_BASE = `source <> 'krasno'
         AND COALESCE(rewritten_body, '') = ''
         AND COALESCE(hidden_reason, '') = ''
         AND rewrite_attempts < 3
         AND id NOT IN (SELECT id FROM admin_deleted)
         AND id NOT IN (SELECT id FROM admin_overrides)`;

export const ARCHIVE_PUBLIC_WHERE = `
    id NOT IN (SELECT id FROM admin_deleted)
    AND COALESCE(hidden_reason, '') = ''
    AND (
      source = 'krasno'
      OR id IN (SELECT id FROM admin_overrides)
      OR COALESCE(rewritten_body, '') <> ''
    )
  `;

export const SYNC_REWRITE_OK_SQL = `
UPDATE archive_items
SET rewritten_title = NULLIF($2, ''),
    rewritten_lead = NULLIF($3, ''),
    rewritten_body = COALESCE(NULLIF($5, ''), rewritten_body),
    hidden_reason = CASE WHEN $6 = 'hide' THEN COALESCE(NULLIF($7, ''), 'moderation') ELSE NULL END,
    image_clean_state = CASE WHEN $6 = 'hide' AND image_clean_state = 'pending' THEN 'none' ELSE image_clean_state END,
    rewrite_attempts = 0,
    rubric = CASE
      WHEN $4 IN ('news', 'объявления') THEN 'news'
      WHEN $4 = 'афиша' THEN 'afisha'
      WHEN $4 = 'транспорт' THEN CASE WHEN rubric IN ('road', 'transport') THEN rubric ELSE 'transport' END
      WHEN $4 = 'жкх' THEN CASE WHEN rubric IN ('water', 'power') THEN rubric ELSE 'water' END
      ELSE rubric
    END
WHERE id = $1
  AND id NOT IN (SELECT id FROM admin_overrides)
  AND id NOT IN (SELECT id FROM admin_deleted)
  AND COALESCE(hidden_reason, '') <> 'admin'
`;

export const SYNC_REWRITE_FAIL_SQL = `
UPDATE archive_items
SET rewrite_attempts = GREATEST(rewrite_attempts, $2),
    hidden_reason = CASE
      WHEN $2 >= 3 AND COALESCE(rewritten_body, '') = '' THEN $3
      ELSE hidden_reason
    END,
    image_clean_state = CASE
      WHEN $2 >= 3 AND COALESCE(rewritten_body, '') = '' AND image_clean_state = 'pending' THEN 'none'
      ELSE image_clean_state
    END
WHERE id = $1
  AND id NOT IN (SELECT id FROM admin_overrides)
  AND id NOT IN (SELECT id FROM admin_deleted)
  AND COALESCE(hidden_reason, '') <> 'admin'
`;

export const REWRITE_QUEUE_FRESH = `(
           first_seen >= $1::timestamptz
           OR COALESCE(published_at, first_seen) >= $1::timestamptz
           OR rewrite_attempts > 0
         )`;

export async function listRewriteQueue(limit = 40, now = Date.now()): Promise<CityItem[]> {
  const store = sharedStore();
  if (!store) return [];
  try {
    return await store.rewriteQueue(limit, now);
  } catch (error) {
    console.error(`[archive] очередь: ${archiveError(error)}`);
    return [];
  }
}

export async function readRewriteItem(id: string): Promise<CityItem | null> {
  const store = sharedStore();
  if (!store) return null;
  try {
    return await store.rewriteItem(id);
  } catch (error) {
    console.error(`[archive] материал очереди: ${archiveError(error)}`);
    return null;
  }
}

export async function resetStoredRewriteAttempts(id: string): Promise<void> {
  const store = sharedStore();
  if (!store) return;
  try {
    await store.resetRewriteAttempts(id);
  } catch (error) {
    console.error(`[archive] сброс попыток: ${archiveError(error)}`);
  }
}

export async function readRewriteStates(ids: readonly string[]): Promise<ArchiveRewriteState[]> {
  const store = sharedStore();
  if (!store) return [];
  try {
    return await store.rewriteStates(ids);
  } catch (error) {
    console.error(`[archive] статусы редактуры: ${archiveError(error)}`);
    return [];
  }
}

export async function publicArchiveRows(limit = 400): Promise<StoredArchiveRow[] | null> {
  const store = sharedStore();
  if (!store) return null;
  try {
    return await store.publicRows(limit);
  } catch (error) {
    console.error(`[archive] лента: ${archiveError(error)}`);
    return null;
  }
}

export async function archiveQueueCounts(): Promise<{ pending: number; failed: number } | null> {
  const store = sharedStore();
  if (!store) return null;
  try {
    return await store.queueCounts();
  } catch {
    return null;
  }
}

export async function syncStoredRewrites(snapshot: LlmSnapshot, now = Date.now()): Promise<void> {
  const store = sharedStore();
  if (!store) return;
  try {
    await store.syncRewrites(snapshot, now);
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    console.error(`[archive] правки не записались: ${message}`);
  }
}

function archiveError(error: unknown): string {
  return error instanceof Error ? error.message : "error";
}

export async function listArchive(input?: unknown): Promise<ListResult> {
  const query = parseArchiveQuery(input);
  const store = sharedStore();
  if (!store) return emptyList(query, false, false);
  try {
    return await store.list(input);
  } catch (error) {
    console.error(`[archive] список: ${archiveError(error)}`);
    return emptyList(query, true, true);
  }
}

export async function searchArchive(input?: unknown): Promise<SearchResult> {
  const query = parseSearchQuery(input);
  const store = sharedStore();
  if (!store) return { enabled: false, unavailable: false, query, items: [] };
  try {
    return await store.search(input);
  } catch (error) {
    console.error(`[archive] поиск: ${archiveError(error)}`);
    return { enabled: true, unavailable: true, query, items: [] };
  }
}

export async function readArchiveItem(id: string): Promise<ItemResult> {
  const store = sharedStore();
  if (!store) return { enabled: false, unavailable: false, item: null };
  try {
    const item = await store.get(id);
    return { enabled: true, unavailable: false, item };
  } catch (error) {
    console.error(`[archive] материал: ${archiveError(error)}`);
    return { enabled: true, unavailable: true, item: null };
  }
}

export async function archiveItemHidden(id: string): Promise<boolean> {
  const store = sharedStore();
  if (!store || !id) return false;
  try {
    return await store.isHidden(id);
  } catch {
    return false;
  }
}
