import pg from "pg";
import type { CityDigest, CityItem, Kind } from "../city-feed.ts";
import { isCommercialAd } from "../ads.ts";
import { readEnv } from "../env.server.ts";
import { sharedStore } from "../archive/store.ts";

export type ManualInput = {
  id?: string;
  headline: string;
  lead: string;
  body: string;
  category: string;
  imageUrl?: string;
  at?: string;
};

const hits = new Map<string, number[]>();

export function loginAllowed(ip: string, now = Date.now()): boolean {
  const recent = (hits.get(ip) ?? []).filter((at) => now - at < 60_000);
  if (recent.length >= 5) {
    hits.set(ip, recent);
    return false;
  }
  recent.push(now);
  hits.set(ip, recent);
  return true;
}

function poolOf(url: string): pg.Pool {
  const host = globalThis as unknown as { __ksAdminPool?: pg.Pool; __ksAdminUrl?: string };
  if (host.__ksAdminPool && host.__ksAdminUrl === url) return host.__ksAdminPool;
  host.__ksAdminPool = new pg.Pool({ connectionString: url, max: 2 });
  host.__ksAdminUrl = url;
  return host.__ksAdminPool;
}

async function readyPool(): Promise<pg.Pool | null> {
  const url = readEnv("DATABASE_URL");
  if (!url) return null;
  const store = sharedStore();
  if (!store) return null;
  await store.migrate();
  return poolOf(url);
}

function asKind(category: string): Kind {
  if (category === "zhkh" || category === "жкх") return "water";
  if (category === "transport" || category === "транспорт") return "transport";
  if (category === "afisha" || category === "афиша") return "afisha";
  return "news";
}

export async function hiddenSets(): Promise<{ ids: Set<string>; urls: Set<string> }> {
  const ids = new Set<string>();
  const urls = new Set<string>();
  const pool = await readyPool();
  if (!pool) return { ids, urls };
  const rows = await pool.query<{ id: string; url: string }>("SELECT id, url FROM admin_deleted");
  for (const row of rows.rows) {
    ids.add(row.id);
    if (row.url) urls.add(row.url);
  }
  return { ids, urls };
}

export async function hideItem(id: string, url = ""): Promise<void> {
  const pool = await readyPool();
  if (!pool) throw new Error("архив не подключён");
  await pool.query(
    `INSERT INTO admin_deleted (id, url) VALUES ($1, $2)
     ON CONFLICT (id) DO UPDATE SET url = EXCLUDED.url`,
    [id, url],
  );
}

export async function saveManual(input: ManualInput): Promise<string> {
  const pool = await readyPool();
  if (!pool) throw new Error("архив не подключён");
  const id = input.id?.startsWith("krasno/") ? input.id : `krasno/${crypto.randomUUID()}`;
  const at = input.at && !Number.isNaN(Date.parse(input.at)) ? new Date(input.at) : new Date();
  const text = [input.lead.trim(), input.body.trim()].filter(Boolean).join("\n\n");
  await pool.query(
    `INSERT INTO archive_items (
       id, source, source_title, url, title, lead, body, rubric, published_at,
       image_url, fingerprint, first_seen, last_seen
     ) VALUES (
       $1, 'krasno', 'Красноармейск Сегодня', '', $2, $3, $4, $5, $6, $7, $1, $6, $6
     )
     ON CONFLICT (id) DO UPDATE SET
       title = EXCLUDED.title,
       lead = EXCLUDED.lead,
       body = EXCLUDED.body,
       rubric = EXCLUDED.rubric,
       published_at = EXCLUDED.published_at,
       image_url = EXCLUDED.image_url,
       last_seen = EXCLUDED.last_seen
     WHERE archive_items.source = 'krasno'`,
    [id, input.headline.trim(), input.lead.trim(), text || input.headline.trim(), asKind(input.category), at, input.imageUrl?.trim() || null],
  );
  return id;
}

function manualItem(row: {
  id: string;
  title: string;
  lead: string;
  body: string;
  rubric: string;
  published_at: Date | string | null;
  image_url: string | null;
}): CityItem {
  const at = row.published_at instanceof Date ? row.published_at.toISOString() : row.published_at || new Date().toISOString();
  return {
    id: row.id,
    at,
    text: row.body,
    url: "",
    source: "krasno",
    sourceTitle: "Красноармейск Сегодня",
    image: row.image_url,
    forwardedFrom: null,
    kind: asKind(row.rubric),
    title: row.title,
    lead: row.lead,
    fingerprint: row.id,
    alsoReported: [],
    dedup: { clusterId: row.id, stage: "none", score: 1, borderline: false },
  };
}

function adItem(item: CityItem): boolean {
  return isCommercialAd(`${item.title}\n${item.text}`);
}

export function stripHidden(digest: CityDigest, ids: ReadonlySet<string>, urls: ReadonlySet<string>): CityDigest {
  const droppedUrls = new Set<string>(urls);
  for (const item of [...digest.items, ...(digest.catalog ?? [])]) {
    if (ids.has(item.id) || adItem(item)) {
      if (item.url) droppedUrls.add(item.url);
    }
  }
  const keep = (item: CityItem) => !ids.has(item.id) && !adItem(item);
  const items = digest.items.filter(keep);
  const catalog = (digest.catalog ?? items).filter(keep);
  const quiet = (slot: CityDigest["slots"]["water"]) =>
    slot.url && droppedUrls.has(slot.url) ? { state: "no" as const, line: "Свежих сообщений нет" } : slot;
  return {
    ...digest,
    items,
    catalog,
    outages: digest.outages.filter((row) => !droppedUrls.has(row.url)),
    afisha: digest.afisha.filter((row) => !droppedUrls.has(row.url)),
    events: digest.events.filter((row) => !droppedUrls.has(row.url)),
    slots: {
      water: quiet(digest.slots.water),
      power: quiet(digest.slots.power),
      road: quiet(digest.slots.road),
    },
  };
}

export async function overlayAdmin(digest: CityDigest): Promise<CityDigest> {
  const { ids, urls } = await hiddenSets();
  let next = stripHidden(digest, ids, urls);
  const pool = await readyPool();
  if (!pool) return next;
  const rows = await pool.query<{
    id: string;
    title: string;
    lead: string;
    body: string;
    rubric: string;
    published_at: Date | null;
    image_url: string | null;
  }>(
    `SELECT id, title, lead, body, rubric, published_at, image_url
     FROM archive_items
     WHERE source = 'krasno' AND id NOT IN (SELECT id FROM admin_deleted)
     ORDER BY published_at DESC NULLS LAST
     LIMIT 30`,
  );
  const manual = rows.rows.map(manualItem).filter((item) => !ids.has(item.id));
  if (!manual.length) return next;
  const seen = new Set(next.items.map((item) => item.id));
  const extra = manual.filter((item) => !seen.has(item.id));
  next = {
    ...next,
    items: [...extra, ...next.items].slice(0, 30),
    catalog: [...manual, ...(next.catalog ?? next.items).filter((item) => !manual.some((row) => row.id === item.id))],
  };
  return next;
}
