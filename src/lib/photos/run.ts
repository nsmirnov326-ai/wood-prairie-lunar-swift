import pg from "pg";
import { sharedStore } from "../archive/store.ts";
import { readEnv } from "../env.server.ts";
import { kraftyouBotPost } from "../city-feed.ts";
import { cropBottomBanner } from "./banner.ts";
import {
  CLEAN_TIMEOUT_MS,
  cleanConfigFrom,
  cleanOneImage,
  publicClean,
  sanitizeCleanError,
  storedCleanError,
  tokenSource,
  type CleanConfig,
} from "./clean.ts";
import { photoCleanNote, rememberPhotoOriginal, saveCleanedPhoto, type PhotoSql } from "./persist.ts";

const PHOTO_QUEUE_SINCE = "2026-12-29T00:00:00+03:00";

const KEYS = [
  "cf_account",
  "cf_token",
  "cf_enabled",
  "cf_cap",
  "cf_day",
  "cf_used",
  "cf_errors",
  "cf_last_error",
  "cf_last_error_at",
  "cf_last_ok_at",
];

function poolOf(url: string): pg.Pool {
  const host = globalThis as unknown as { __ksPhotoPool?: pg.Pool; __ksPhotoUrl?: string };
  if (host.__ksPhotoPool && host.__ksPhotoUrl === url) return host.__ksPhotoPool;
  host.__ksPhotoPool = new pg.Pool({ connectionString: url, max: 1 });
  host.__ksPhotoUrl = url;
  return host.__ksPhotoPool;
}

async function db(): Promise<pg.Pool | null> {
  const url = readEnv("DATABASE_URL");
  const store = sharedStore();
  if (!url || !store) return null;
  await store.migrate();
  return poolOf(url);
}

function moscowDay(now: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Moscow" }).format(new Date(now));
}

async function settings(now: number): Promise<CleanConfig> {
  const pool = await db();
  if (!pool) return cleanConfigFrom({ used: 0, errors: 0 });
  const rows = await pool.query<{ key: string; value: string }>(
    "SELECT key, value FROM admin_settings WHERE key = ANY($1::text[])",
    [KEYS],
  );
  const map = new Map(rows.rows.map((row) => [row.key, row.value]));
  const day = moscowDay(now);
  const same = map.get("cf_day") === day;
  return cleanConfigFrom({
    account: map.get("cf_account"),
    token: map.get("cf_token"),
    enabled: map.get("cf_enabled"),
    cap: map.get("cf_cap"),
    used: same ? Number(map.get("cf_used") ?? 0) : 0,
    errors: same ? Number(map.get("cf_errors") ?? 0) : 0,
  });
}

async function put(key: string, value: string, pool: pg.Pool): Promise<void> {
  await pool.query(
    `INSERT INTO admin_settings (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [key, value],
  );
}

export async function imageStatus(now = Date.now()) {
  const pool = await db();
  const config = await settings(now);
  const view = publicClean(config);
  let pending = 0;
  let failed = 0;
  let lastError: string | null = null;
  let lastErrorAt: string | null = null;
  let lastOkAt: string | null = null;
  let source = tokenSource(null);
  if (pool) {
    const rows = await pool.query<{ key: string; value: string }>(
      "SELECT key, value FROM admin_settings WHERE key = ANY($1::text[])",
      [KEYS],
    );
    const map = new Map(rows.rows.map((row) => [row.key, row.value]));
    source = tokenSource(map.get("cf_token"));
    lastError = map.get("cf_last_error") || null;
    lastErrorAt = map.get("cf_last_error_at") || null;
    lastOkAt = map.get("cf_last_ok_at") || null;
    const counts = await pool.query<{ pending: number; failed: number }>(
      `SELECT
         count(*) FILTER (
           WHERE image_clean_state = 'pending'
             AND image_url IS NOT NULL
             AND COALESCE(rewritten_body, '') <> ''
             AND COALESCE(hidden_reason, '') = ''
             AND COALESCE(published_at, first_seen) >= $1::timestamptz
             AND id NOT IN (SELECT id FROM admin_deleted)
         )::int AS pending,
         count(*) FILTER (
           WHERE image_clean_state = 'failed'
             AND image_url IS NOT NULL
             AND COALESCE(rewritten_body, '') <> ''
             AND COALESCE(hidden_reason, '') = ''
             AND id NOT IN (SELECT id FROM admin_deleted)
         )::int AS failed
       FROM archive_items`,
      [PHOTO_QUEUE_SINCE],
    );
    pending = counts.rows[0]?.pending ?? 0;
    failed = counts.rows[0]?.failed ?? 0;
  }
  return { ...view, cfTokenSource: source, cfPending: pending, cfFailed: failed, cfLastError: lastError, cfLastErrorAt: lastErrorAt, cfLastOkAt: lastOkAt };
}

export async function saveCleanSettings(input: {
  account?: string;
  token?: string;
  enabled?: boolean;
  cap?: number;
}): Promise<void> {
  const pool = await db();
  if (!pool) throw new Error("store");
  if (typeof input.account === "string" && input.account.trim()) await put("cf_account", input.account.trim(), pool);
  if (typeof input.token === "string" && input.token.trim()) await put("cf_token", input.token.trim(), pool);
  if (typeof input.enabled === "boolean") await put("cf_enabled", input.enabled ? "1" : "0", pool);
  if (typeof input.cap === "number") await put("cf_cap", String(input.cap), pool);
}

export async function setImageChoice(id: string, show: "clean" | "original"): Promise<void> {
  const pool = await db();
  if (!pool) throw new Error("store");
  await pool.query(`UPDATE archive_items SET image_show = $2 WHERE id = $1`, [id, show]);
}

export async function rerunImage(id: string): Promise<void> {
  const pool = await db();
  if (!pool) throw new Error("store");
  await pool.query(
    `UPDATE archive_items
     SET image_clean_state = 'pending',
         image_clean_attempts = 0,
         image_clean_error = NULL
     WHERE id = $1 AND image_url IS NOT NULL`,
    [id],
  );
}

/** Чистить можно только уже переписанный и не скрытый материал. */
export function photoCleanEligible(row: {
  rewrittenBody: string | null;
  hiddenReason: string | null;
  deleted?: boolean;
}): boolean {
  return Boolean(row.rewrittenBody?.trim()) && !row.hiddenReason && !row.deleted;
}

type CleanRow = {
  id: string;
  image_url: string;
  image_clean_attempts: number;
  source: string;
  title: string;
  body: string;
};

async function downloadPhoto(url: string, fetchImpl: typeof fetch): Promise<Buffer> {
  if (url.startsWith("data:image/")) {
    const comma = url.indexOf(",");
    if (comma < 0) throw new Error("fetch");
    return Buffer.from(url.slice(comma + 1), "base64");
  }
  const downloaded = await fetchImpl(url, { signal: AbortSignal.timeout(CLEAN_TIMEOUT_MS) });
  if (!downloaded.ok) throw new Error("fetch");
  return Buffer.from(await downloaded.arrayBuffer());
}

function sqlOfPool(pool: pg.Pool): PhotoSql {
  return {
    query: async <T extends Record<string, unknown> = Record<string, unknown>>(text: string, params?: unknown[]) => {
      const result = await pool.query(text, params);
      return { rows: result.rows as T[] };
    },
  };
}

async function markCleanOk(pool: pg.Pool, id: string, data: string, note: string, now: number): Promise<void> {
  await saveCleanedPhoto(sqlOfPool(pool), { id, data, note, at: now });
  await put("cf_last_ok_at", new Date(now).toISOString(), pool);
}

async function markCleanFail(pool: pg.Pool, row: CleanRow, error: unknown, now: number): Promise<void> {
  const attempts = row.image_clean_attempts + 1;
  const reason = storedCleanError(error);
  await put("cf_last_error", sanitizeCleanError(error), pool);
  await put("cf_last_error_at", new Date(now).toISOString(), pool);
  await pool.query(
    `UPDATE archive_items
     SET image_clean_attempts = $2,
         image_clean_state = CASE WHEN $2 >= 3 THEN 'failed' ELSE 'pending' END,
         image_clean_error = $3
     WHERE id = $1`,
    [row.id, attempts, reason],
  );
}

async function failStuck(pool: pg.Pool): Promise<void> {
  await pool.query(
    `UPDATE archive_items
     SET image_clean_state = 'failed',
         image_clean_error = COALESCE(NULLIF(image_clean_error, ''), 'Не удалось очистить фото')
     WHERE image_url IS NOT NULL
       AND image_clean_attempts >= 3
       AND COALESCE(image_clean_state, '') NOT IN ('ok', 'failed')`,
  );
}

function isRateLimitError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return /\b429\b|rate.?limit|too many|quota/i.test(msg);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function saveProvisionalCrop(pool: pg.Pool, id: string, buf: Buffer, now: number): Promise<void> {
  const data = `data:image/jpeg;base64,${buf.toString("base64")}`;
  await pool.query(
    `UPDATE archive_items
     SET image_clean = $2,
         image_clean_note = $3,
         image_cleaned_at = to_timestamp($4 / 1000.0)
     WHERE id = $1 AND image_clean_state = 'pending'`,
    [id, data, "Локальная обрезка плашки (ждёт Cloudflare)", now],
  );
}

async function cleanRow(
  pool: pg.Pool,
  row: CleanRow,
  config: CleanConfig,
  fetchImpl: typeof fetch,
  now: number,
  localOnly = false,
): Promise<"ok" | "fail" | "rate_limit" | "skip"> {
  if (kraftyouBotPost(row.source, row.title, row.body)) return "skip";
  if (!/^https?:\/\//i.test(row.image_url) && !row.image_url.startsWith("data:image/")) return "skip";
  if (!config.enabled || !config.token) return "skip";
  let bannerCropped: Buffer | null = null;
  try {
    await rememberPhotoOriginal(sqlOfPool(pool), row.id);
    const raw = await downloadPhoto(row.image_url, fetchImpl);
    const banner = await cropBottomBanner(raw).catch(() => ({ buffer: raw, cropped: false, cutY: null }));
    if (banner.cropped) bannerCropped = banner.buffer;
    if (localOnly) {
      if (bannerCropped) await saveProvisionalCrop(pool, row.id, bannerCropped, now);
      return "skip";
    }
    const cleaned = await cleanOneImage(banner.buffer, config, fetchImpl);
    const data = `data:image/jpeg;base64,${cleaned.toString("base64")}`;
    await markCleanOk(pool, row.id, data, photoCleanNote(banner.cropped), now);
    return "ok";
  } catch (error) {
    const limited = isRateLimitError(error);
    if (limited) {
      // Не сжигаем попытки поста из-за временного 429 Cloudflare; если есть нижняя плашка — сразу прячем её локальной обрезкой, оставляя пост в pending.
      if (bannerCropped) await saveProvisionalCrop(pool, row.id, bannerCropped, now).catch(() => undefined);
      await put("cf_last_error", sanitizeCleanError(error), pool).catch(() => undefined);
      await put("cf_last_error_at", new Date(now).toISOString(), pool).catch(() => undefined);
      return "rate_limit";
    }
    try {
      await markCleanFail(pool, row, error, now);
    } catch {
      await pool.query(
        `UPDATE archive_items
         SET image_clean_state = 'failed',
             image_clean_error = $2
         WHERE id = $1 AND COALESCE(image_clean_state, '') <> 'ok'`,
        [row.id, storedCleanError(error)],
      ).catch(() => undefined);
    }
    return "fail";
  }
}

/** Только новые снимки со статусом pending. Старые строки со статусом NULL не берём. */
export async function cleanNewPhotos(now = Date.now(), fetchImpl: typeof fetch = fetch): Promise<void> {
  if (process.env["NODE_TEST_CONTEXT"] && process.env["PHOTO_CLEAN_TEST"] !== "1") return;
  const pool = await db();
  if (!pool) return;
  await failStuck(pool);
  const config = await settings(now);
  if (!config.enabled || !config.token) return;
  const rows = await pool.query<CleanRow>(
    `SELECT id, image_url, image_clean_attempts, source, title, body
     FROM archive_items
     WHERE image_clean_state = 'pending' AND image_clean_attempts < 3 AND image_url IS NOT NULL
       AND COALESCE(rewritten_body, '') <> ''
       AND COALESCE(hidden_reason, '') = ''
       AND COALESCE(published_at, first_seen) >= $1::timestamptz
       AND id NOT IN (SELECT id FROM admin_deleted)
     ORDER BY published_at DESC NULLS LAST, first_seen DESC
     LIMIT 12`,
    [PHOTO_QUEUE_SINCE],
  );
  const day = moscowDay(now);
  let used = config.used;
  let errors = config.errors;
  const paceMs = process.env["NODE_TEST_CONTEXT"] ? 0 : 2000;
  let cfLimited = false;
  for (let i = 0; i < rows.rows.length; i += 1) {
    const row = rows.rows[i]!;
    if (!cfLimited && i > 0 && paceMs > 0) await sleep(paceMs);
    const result = await cleanRow(pool, row, config, fetchImpl, now, cfLimited);
    if (result === "ok") used += 1;
    if (result === "fail") errors += 1;
    if (result === "rate_limit") {
      errors += 1;
      cfLimited = true;
    }
  }
  await put("cf_day", day, pool);
  await put("cf_used", String(used), pool);
  await put("cf_errors", String(errors), pool);
}

/** Одна строка после «Повторить». Ошибка пишется в базу, статус не зависает. */
export async function cleanOnePhoto(id: string, now = Date.now(), fetchImpl: typeof fetch = fetch): Promise<void> {
  const pool = await db();
  if (!pool) return;
  await failStuck(pool);
  const config = await settings(now);
  const rows = await pool.query<CleanRow>(
    `SELECT id, image_url, image_clean_attempts, source, title, body
     FROM archive_items
     WHERE id = $1 AND image_url IS NOT NULL`,
    [id],
  );
  const row = rows.rows[0];
  if (!row) return;
  if (!config.enabled || !config.token) {
    await pool.query(
      `UPDATE archive_items
       SET image_clean_state = 'failed',
           image_clean_error = $2
       WHERE id = $1 AND image_clean_state = 'pending'`,
      [id, storedCleanError(new Error("token"))],
    );
    return;
  }
  const result = await cleanRow(pool, row, config, fetchImpl, now);
  if (result === "skip") {
    await pool.query(
      `UPDATE archive_items
       SET image_clean_state = CASE WHEN image_clean_attempts >= 3 THEN 'failed' ELSE 'pending' END,
           image_clean_error = COALESCE(image_clean_error, 'Не удалось очистить фото')
       WHERE id = $1 AND image_clean_state = 'pending'`,
      [id],
    );
  }
}

export function kickPhotoClean(id: string): void {
  void cleanOnePhoto(id).catch(async () => {
    const pool = await db().catch(() => null);
    if (!pool) return;
    await pool.query(
      `UPDATE archive_items
       SET image_clean_state = 'failed',
           image_clean_error = COALESCE(NULLIF(image_clean_error, ''), 'Не удалось очистить фото')
       WHERE id = $1 AND image_clean_state = 'pending'`,
      [id],
    ).catch(() => undefined);
  });
}
