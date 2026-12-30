import pg from "pg";
import { sharedStore } from "./archive/store.ts";
import { readEnv } from "./env.server.ts";
import { mediaIdOf } from "./admin/photo.ts";
import { usableImage } from "./photos.ts";
import {
  adStatus,
  isAdPlace,
  moscowToday,
  slotLabel,
  type AdPlace,
  type AdStatus,
} from "./ad-slots-view.ts";

export type { AdPlace, AdStatus };
export { AD_SLOTS, AD_STATUS_LABEL, adStatus, isAdPlace, moscowToday, publicSlotView, slotLabel } from "./ad-slots-view.ts";

export type AdRecord = {
  id: string;
  slot: AdPlace;
  imageUrl: string;
  link: string;
  headline: string;
  mark: string;
  active: boolean;
  startsOn: string | null;
  endsOn: string | null;
};

export type AdCreative = {
  id: string;
  slot: AdPlace;
  imageUrl: string;
  link: string;
  headline: string;
  mark: string;
};

export type AdminAd = AdRecord & {
  status: AdStatus;
  slotLabel: string;
};

export type SqlClient = {
  query: <T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    params?: unknown[],
  ) => Promise<{ rows: T[] }>;
};

type DbRow = {
  id: string;
  slot: string;
  image_url: string;
  link: string;
  headline: string | null;
  mark: string | null;
  starts_on: string | Date | null;
  ends_on: string | Date | null;
  active: boolean;
};

const memory: AdRecord[] = [];

function poolOf(url: string): pg.Pool {
  const host = globalThis as unknown as { __ksAds?: pg.Pool; __ksAdsUrl?: string };
  if (host.__ksAds && host.__ksAdsUrl === url) return host.__ksAds;
  host.__ksAds = new pg.Pool({ connectionString: url, max: 1 });
  host.__ksAdsUrl = url;
  return host.__ksAds;
}

export async function adsDb(): Promise<pg.Pool | null> {
  const url = readEnv("DATABASE_URL");
  const store = sharedStore();
  if (!url || !store) return null;
  await store.migrate();
  return poolOf(url);
}

function ymd(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(String(value).trim());
  return match?.[1] ?? null;
}

/** Баннер из редакции — только файл, сохранённый в `/api/media/...`. */
export function adminAdImage(url: string | null | undefined): string | null {
  const trimmed = (url ?? "").trim();
  return mediaIdOf(trimmed) ? trimmed : null;
}

/**
 * Ссылка перехода. Принимаем https://, http://, адрес без протокола (site.ru, t.me/..., vk.com/...)
 * и ник Telegram @channel. Без протокола дописываем https://. Всё остальное — отказ.
 */
export function adLink(value: string | null | undefined): string {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return "";
  if (/\s/.test(trimmed)) throw new Error("link");
  const nick = /^@([A-Za-z0-9_]{3,64})$/.exec(trimmed);
  if (nick) return `https://t.me/${nick[1]}`;
  if (/^https?:\/\/[^\s/?#]+/i.test(trimmed)) return trimmed;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) throw new Error("link");
  if (/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?::\d+)?(?:[/?#][^\s]*)?$/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  throw new Error("link");
}

export function adDate(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) throw new Error("date");
  return trimmed;
}

/** На сайте слот виден только у живой карточки с картинкой. Иначе — ничего. */
export function publicAdCreative(row: AdRecord | undefined, today = moscowToday()): AdCreative | null {
  if (!row) return null;
  if (adStatus(row, today) !== "active") return null;
  const image = usableImage(row.imageUrl);
  if (!image) return null;
  return {
    id: row.id,
    slot: row.slot,
    imageUrl: image,
    link: row.link,
    headline: row.headline,
    mark: row.mark,
  };
}

function asRecord(row: DbRow): AdRecord | null {
  if (!isAdPlace(row.slot)) return null;
  return {
    id: row.id,
    slot: row.slot,
    imageUrl: row.image_url,
    link: row.link ?? "",
    headline: row.headline ?? "",
    mark: row.mark ?? "",
    active: row.active !== false,
    startsOn: ymd(row.starts_on),
    endsOn: ymd(row.ends_on),
  };
}

function toAdmin(row: AdRecord, today = moscowToday()): AdminAd {
  return { ...row, status: adStatus(row, today), slotLabel: slotLabel(row.slot) };
}

export async function readAds(sql: SqlClient | null): Promise<AdRecord[]> {
  if (!sql) return [...memory];
  const result = await sql.query<DbRow>(
    `SELECT id, slot, image_url, link, headline, mark,
            starts_on::text AS starts_on, ends_on::text AS ends_on, active
     FROM ad_slots
     ORDER BY updated_at DESC, id DESC`,
  );
  return result.rows.map(asRecord).filter((row): row is AdRecord => Boolean(row));
}

export async function readAd(sql: SqlClient | null, id: string): Promise<AdRecord | null> {
  return (await readAds(sql)).find((row) => row.id === id) ?? null;
}

export async function listAdminAds(sql: SqlClient | null, now = Date.now()): Promise<AdminAd[]> {
  const today = moscowToday(now);
  return (await readAds(sql)).map((row) => toAdmin(row, today));
}

export async function listLiveAds(
  sql: SqlClient | null,
  now = Date.now(),
): Promise<Partial<Record<AdPlace, AdCreative>>> {
  const today = moscowToday(now);
  const out: Partial<Record<AdPlace, AdCreative>> = {};
  for (const row of await readAds(sql)) {
    const creative = publicAdCreative(row, today);
    if (!creative || out[creative.slot]) continue;
    out[creative.slot] = creative;
  }
  return out;
}

function remember(next: AdRecord): void {
  const index = memory.findIndex((row) => row.id === next.id);
  if (index >= 0) memory[index] = next;
  else memory.unshift(next);
}

export async function saveAdRecord(
  sql: SqlClient | null,
  input: {
    id?: string;
    slot: unknown;
    imageUrl: string;
    link?: string;
    headline?: string;
    mark?: string;
    active?: boolean;
    startsOn?: string | null;
    endsOn?: string | null;
  },
): Promise<AdRecord> {
  if (!isAdPlace(input.slot)) throw new Error("slot");
  const id = (input.id ?? "").trim() || `slot/${crypto.randomUUID()}`;
  const current = await readAd(sql, id);
  const uploaded = adminAdImage(input.imageUrl);
  const kept =
    current && input.imageUrl.trim() === current.imageUrl && usableImage(current.imageUrl)
      ? current.imageUrl
      : null;
  const imageUrl = uploaded ?? kept;
  if (!imageUrl) throw new Error("image");
  const startsOn = adDate(input.startsOn);
  const endsOn = adDate(input.endsOn);
  if (startsOn && endsOn && startsOn > endsOn) throw new Error("date");
  const next: AdRecord = {
    id,
    slot: input.slot,
    imageUrl,
    link: adLink(input.link),
    headline: (input.headline ?? "").trim().slice(0, 140),
    mark: (input.mark ?? "").trim().slice(0, 160),
    active: input.active !== false,
    startsOn,
    endsOn,
  };
  if (!sql) {
    remember(next);
    return next;
  }
  await sql.query(
    `INSERT INTO ad_slots (id, slot, image_url, link, headline, mark, starts_on, ends_on, active, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, now())
     ON CONFLICT (id) DO UPDATE SET
       slot = EXCLUDED.slot,
       image_url = EXCLUDED.image_url,
       link = EXCLUDED.link,
       headline = EXCLUDED.headline,
       mark = EXCLUDED.mark,
       starts_on = EXCLUDED.starts_on,
       ends_on = EXCLUDED.ends_on,
       active = EXCLUDED.active,
       updated_at = now()`,
    [
      next.id,
      next.slot,
      next.imageUrl,
      next.link,
      next.headline,
      next.mark,
      next.startsOn,
      next.endsOn,
      next.active,
    ],
  );
  remember(next);
  return next;
}

export async function setAdActive(sql: SqlClient | null, id: string, active: boolean): Promise<AdRecord> {
  const current = await readAd(sql, id);
  if (!current) throw new Error("missing");
  const next = { ...current, active };
  if (!sql) {
    remember(next);
    return next;
  }
  await sql.query(`UPDATE ad_slots SET active = $2, updated_at = now() WHERE id = $1`, [id, active]);
  remember(next);
  return next;
}

export async function removeAd(sql: SqlClient | null, id: string): Promise<void> {
  const current = await readAd(sql, id);
  if (!current) throw new Error("missing");
  if (!sql) {
    const index = memory.findIndex((row) => row.id === id);
    if (index >= 0) memory.splice(index, 1);
    return;
  }
  await sql.query(`DELETE FROM ad_slots WHERE id = $1`, [id]);
  const index = memory.findIndex((row) => row.id === id);
  if (index >= 0) memory.splice(index, 1);
}

export function resetAdMemory(): void {
  memory.length = 0;
}
