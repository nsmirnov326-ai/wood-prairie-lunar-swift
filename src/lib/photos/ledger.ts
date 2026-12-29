import pg from "pg";
import { sharedStore } from "../archive/store.ts";
import { readEnv } from "../env.server.ts";
import { humanCleanError } from "./clean.ts";
import { photoThumbUrl } from "./persist.ts";
import { kickPhotoClean } from "./run.ts";

export type SqlClient = {
  query: <T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    params?: unknown[],
  ) => Promise<{ rows: T[] }>;
};

export type PhotoTab = "all" | "pending" | "ok" | "failed" | "original";

export type PhotoCounts = {
  all: number;
  pending: number;
  ok: number;
  failed: number;
  original: number;
};

export type PhotoLedgerItem = {
  id: string;
  title: string;
  source: string;
  sourceTitle: string;
  at: string | null;
  state: string;
  attempts: number;
  show: "clean" | "original";
  error: string | null;
  hasOriginal: boolean;
  hasClean: boolean;
  originalThumb: string | null;
  cleanThumb: string | null;
  cleanedAt: string | null;
  cleanNote: string | null;
};

export type PhotoLedger = {
  counts: PhotoCounts;
  items: PhotoLedgerItem[];
};

const LIMIT_DEFAULT = 150;
const LIMIT_MAX = 200;

let boundSql: SqlClient | null = null;

export function bindPhotoSql(sql: SqlClient | null): void {
  boundSql = sql;
}

function poolOf(url: string): pg.Pool {
  const host = globalThis as unknown as { __ksPhotoLedger?: pg.Pool; __ksPhotoLedgerUrl?: string };
  if (host.__ksPhotoLedger && host.__ksPhotoLedgerUrl === url) return host.__ksPhotoLedger;
  host.__ksPhotoLedger = new pg.Pool({ connectionString: url, max: 2 });
  host.__ksPhotoLedgerUrl = url;
  return host.__ksPhotoLedger;
}

export async function photoLedgerDb(): Promise<SqlClient | null> {
  if (boundSql) return boundSql;
  const url = readEnv("DATABASE_URL");
  const store = sharedStore();
  if (!url || !store) return null;
  await store.migrate();
  return poolOf(url);
}

export function asPhotoTab(value: string | null | undefined): PhotoTab {
  if (value === "pending" || value === "ok" || value === "failed" || value === "original") return value;
  return "all";
}

function thumbUrl(id: string, side: "original" | "clean"): string {
  return photoThumbUrl(id, side);
}

function shownTitle(row: { override_headline: string | null; rewritten_title: string | null; title: string }): string {
  return row.override_headline || row.rewritten_title || row.title;
}

const PHOTO_WHERE = `
  a.image_url IS NOT NULL
  AND a.id NOT IN (SELECT id FROM admin_deleted)
  AND ($1::text = '' OR concat_ws(' ', a.title, a.rewritten_title, o.headline, a.source, a.source_title) ILIKE '%' || $1 || '%')
`;

function tabSql(tab: PhotoTab): string {
  if (tab === "pending") return `AND a.image_clean_state = 'pending'`;
  if (tab === "ok") return `AND a.image_clean_state = 'ok' AND COALESCE(a.image_show, 'clean') <> 'original'`;
  if (tab === "failed") return `AND a.image_clean_state = 'failed'`;
  if (tab === "original") return `AND a.image_show = 'original'`;
  return "";
}

type CountRow = PhotoCounts;
type ListRow = {
  id: string;
  title: string;
  rewritten_title: string | null;
  override_headline: string | null;
  source: string;
  source_title: string;
  published_at: Date | string | null;
  image_clean_state: string | null;
  image_clean_attempts: number | null;
  image_show: string | null;
  image_clean_error: string | null;
  image_cleaned_at: Date | string | null;
  image_clean_note: string | null;
  has_original: boolean;
  has_clean: boolean;
};

function iso(value: Date | string | null): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : value;
}

export async function readPhotoLedger(
  sql: SqlClient,
  input: { tab?: string; q?: string; limit?: number; offset?: number } = {},
): Promise<PhotoLedger> {
  const q = (input.q ?? "").trim();
  const tab = asPhotoTab(input.tab);
  const limit = Math.min(LIMIT_MAX, Math.max(1, Math.floor(input.limit ?? LIMIT_DEFAULT)));
  const offset = Math.max(0, Math.floor(input.offset ?? 0));
  const counts = await sql.query<CountRow>(
    `SELECT
       count(*) FILTER (WHERE a.image_url IS NOT NULL)::int AS all,
       count(*) FILTER (WHERE a.image_url IS NOT NULL AND a.image_clean_state = 'pending')::int AS pending,
       count(*) FILTER (WHERE a.image_url IS NOT NULL AND a.image_clean_state = 'ok' AND COALESCE(a.image_show, 'clean') <> 'original')::int AS ok,
       count(*) FILTER (WHERE a.image_url IS NOT NULL AND a.image_clean_state = 'failed')::int AS failed,
       count(*) FILTER (WHERE a.image_url IS NOT NULL AND a.image_show = 'original')::int AS original
     FROM archive_items a
     LEFT JOIN admin_overrides o ON o.id = a.id
     WHERE ${PHOTO_WHERE}`,
    [q],
  );
  const rows = await sql.query<ListRow>(
    `SELECT a.id, a.title, a.rewritten_title, o.headline AS override_headline,
            a.source, COALESCE(NULLIF(a.source_title, ''), a.source) AS source_title,
            a.published_at, a.image_clean_state, a.image_clean_attempts, a.image_show, a.image_clean_error,
            a.image_cleaned_at, a.image_clean_note,
            (a.image_original IS NOT NULL OR a.image_url IS NOT NULL) AS has_original,
            (a.image_clean IS NOT NULL) AS has_clean
     FROM archive_items a
     LEFT JOIN admin_overrides o ON o.id = a.id
     WHERE ${PHOTO_WHERE}
       ${tabSql(tab)}
     ORDER BY a.published_at DESC NULLS LAST, a.id DESC
     LIMIT $2 OFFSET $3`,
    [q, limit, offset],
  );
  return {
    counts: counts.rows[0] ?? { all: 0, pending: 0, ok: 0, failed: 0, original: 0 },
    items: rows.rows.map((row) => {
      const show = row.image_show === "original" ? "original" : "clean";
      const failed = row.image_clean_state === "failed";
      return {
        id: row.id,
        title: shownTitle(row),
        source: row.source,
        sourceTitle: row.source_title,
        at: iso(row.published_at),
        state: row.image_clean_state || "none",
        attempts: Number(row.image_clean_attempts ?? 0),
        show,
        error: failed || row.image_clean_error ? humanCleanError(row.image_clean_error) : null,
        hasOriginal: Boolean(row.has_original),
        hasClean: Boolean(row.has_clean),
        originalThumb: row.has_original ? thumbUrl(row.id, "original") : null,
        cleanThumb: row.has_clean ? thumbUrl(row.id, "clean") : null,
        cleanedAt: iso(row.image_cleaned_at),
        cleanNote: row.image_clean_note?.trim() || null,
      };
    }),
  };
}

export async function setLedgerShow(sql: SqlClient, id: string, show: "clean" | "original"): Promise<void> {
  await sql.query(`UPDATE archive_items SET image_show = $2 WHERE id = $1 AND image_url IS NOT NULL`, [id, show]);
}

export async function resetLedgerRetry(sql: SqlClient, id: string): Promise<boolean> {
  const result = await sql.query<{ id: string }>(
    `UPDATE archive_items
     SET image_clean_state = 'pending',
         image_clean_attempts = 0,
         image_clean_error = NULL
     WHERE id = $1 AND image_url IS NOT NULL
     RETURNING id`,
    [id],
  );
  return Boolean(result.rows[0]?.id);
}

export async function retryLedgerPhoto(sql: SqlClient, id: string, kick = true): Promise<boolean> {
  const reset = await resetLedgerRetry(sql, id);
  if (!reset) return false;
  if (kick) kickPhotoClean(id);
  return true;
}

type ImageRow = {
  image_url: string | null;
  image_original: string | null;
  image_clean: string | null;
};

export type PhotoBytes = { mime: string; bytes: Buffer } | { redirect: string };

function fromStored(value: string | null | undefined): PhotoBytes | null {
  const raw = (value ?? "").trim();
  if (!raw) return null;
  const data = /^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/i.exec(raw);
  if (data?.[1] && data[2]) {
    return { mime: data[1].toLowerCase(), bytes: Buffer.from(data[2], "base64") };
  }
  if (/^https?:\/\//i.test(raw) || /^\/api\/media\/[A-Za-z0-9_-]+$/.test(raw)) {
    return { redirect: raw };
  }
  return null;
}

export async function readLedgerImage(
  sql: SqlClient,
  id: string,
  side: "original" | "clean",
): Promise<PhotoBytes | null> {
  const rows = await sql.query<ImageRow>(
    `SELECT image_url, image_original, image_clean FROM archive_items WHERE id = $1`,
    [id],
  );
  const row = rows.rows[0];
  if (!row) return null;
  if (side === "clean") return fromStored(row.image_clean);
  return fromStored(row.image_original) ?? fromStored(row.image_url);
}
