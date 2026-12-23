import pg from "pg";
import { sharedStore } from "../archive/store.ts";
import { readEnv } from "../env.server.ts";
import { kraftyouBotPost } from "../city-feed.ts";
import { cleanConfigFrom, cleanOneImage, publicClean, sanitizeCleanError, tokenSource, type CleanConfig } from "./clean.ts";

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
         count(*) FILTER (WHERE image_clean_state = 'pending')::int AS pending,
         count(*) FILTER (WHERE image_clean_state = 'failed')::int AS failed
       FROM archive_items`,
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
    `UPDATE archive_items SET image_clean_state = 'pending', image_clean_attempts = 0 WHERE id = $1 AND image_url IS NOT NULL`,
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

/** Только новые снимки со статусом pending. Старые строки со статусом NULL не берём. */
export async function cleanNewPhotos(now = Date.now(), fetchImpl: typeof fetch = fetch): Promise<void> {
  if (process.env["NODE_TEST_CONTEXT"] && process.env["PHOTO_CLEAN_TEST"] !== "1") return;
  const pool = await db();
  if (!pool) return;
  const config = await settings(now);
  if (!config.enabled || config.used >= config.cap) return;
  const room = Math.min(2, config.cap - config.used);
  const rows = await pool.query<{
    id: string;
    image_url: string;
    image_clean_attempts: number;
    source: string;
    title: string;
    body: string;
  }>(
    `SELECT id, image_url, image_clean_attempts, source, title, body
     FROM archive_items
     WHERE image_clean_state = 'pending' AND image_clean_attempts < 3 AND image_url IS NOT NULL
       AND COALESCE(rewritten_body, '') <> ''
       AND hidden_reason IS NULL
       AND id NOT IN (SELECT id FROM admin_deleted)
     ORDER BY first_seen DESC
     LIMIT $1`,
    [room],
  );
  const day = moscowDay(now);
  let used = config.used;
  let errors = config.errors;
  for (const row of rows.rows) {
    if (kraftyouBotPost(row.source, row.title, row.body)) continue;
    if (!/^https?:\/\//i.test(row.image_url) && !row.image_url.startsWith("data:image/")) continue;
    if (used >= config.cap) break;
    try {
      const downloaded = await fetchImpl(row.image_url);
      if (!downloaded.ok) throw new Error("fetch");
      const cleaned = await cleanOneImage(Buffer.from(await downloaded.arrayBuffer()), config, fetchImpl);
      const data = `data:image/jpeg;base64,${cleaned.toString("base64")}`;
      await pool.query(
        `UPDATE archive_items
         SET image_original = COALESCE(image_original, image_url),
             image_clean = $2,
             image_clean_state = 'ok',
             image_clean_attempts = image_clean_attempts + 1
         WHERE id = $1`,
        [row.id, data],
      );
      used += 1;
      await put("cf_last_ok_at", new Date(now).toISOString(), pool);
    } catch (error) {
      const attempts = row.image_clean_attempts + 1;
      await put("cf_last_error", sanitizeCleanError(error), pool);
      await put("cf_last_error_at", new Date(now).toISOString(), pool);
      await pool.query(
        `UPDATE archive_items
         SET image_clean_attempts = $2,
             image_clean_state = CASE WHEN $2 >= 3 THEN 'failed' ELSE 'pending' END
         WHERE id = $1`,
        [row.id, attempts],
      );
      errors += 1;
    }
  }
  await put("cf_day", day, pool);
  await put("cf_used", String(used), pool);
  await put("cf_errors", String(errors), pool);
}
