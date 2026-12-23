import pg from "pg";
import type { CityDigest, CityItem, Kind } from "../city-feed.ts";
import { isHiddenPromo, stripPromoTails } from "../ads.ts";
import { readEnv } from "../env.server.ts";
import { sharedStore } from "../archive/store.ts";
import { usableImage } from "../photos.ts";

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
  const image = input.imageUrl?.trim() ? usableImage(input.imageUrl) : null;
  if (input.imageUrl?.trim() && !image) throw new Error("image");
  await pool.query(
    `INSERT INTO archive_items (
       id, source, source_title, url, title, lead, body, rubric, published_at,
       image_url, fingerprint, first_seen, last_seen, rewritten_title, rewritten_lead, rewritten_body, image_clean_state
     ) VALUES (
       $1, 'krasno', 'Красноармейск Сегодня', '', $2, $3, $4, $5, $6, $7, $1, $6, $6, $2, $3, $4, 'none'
     )
     ON CONFLICT (id) DO UPDATE SET
       title = EXCLUDED.title,
       lead = EXCLUDED.lead,
       body = EXCLUDED.body,
       rubric = EXCLUDED.rubric,
       published_at = EXCLUDED.published_at,
       image_url = EXCLUDED.image_url,
       rewritten_title = EXCLUDED.rewritten_title,
       rewritten_lead = EXCLUDED.rewritten_lead,
       rewritten_body = EXCLUDED.rewritten_body,
       image_clean_state = 'none',
       last_seen = EXCLUDED.last_seen
     WHERE archive_items.source = 'krasno'`,
    [id, input.headline.trim(), input.lead.trim(), text || input.headline.trim(), asKind(input.category), at, image],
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
  return isHiddenPromo(`${item.title}\n${item.text}`);
}

function scrub(item: CityItem): CityItem {
  return {
    ...item,
    title: stripPromoTails(item.title),
    lead: stripPromoTails(item.lead),
    text: stripPromoTails(item.text),
    rewrite: item.rewrite ? stripPromoTails(item.rewrite) : item.rewrite,
  };
}

export type ItemOverride = {
  id: string;
  headline: string;
  lead: string;
  body: string;
  category: string;
  image_url?: string | null;
};

export async function saveOverride(input: ItemOverride): Promise<void> {
  const pool = await readyPool();
  if (!pool) throw new Error("архив не подключён");
  const image = input.image_url === undefined ? undefined : input.image_url?.trim() ? usableImage(input.image_url) : "";
  if (input.image_url?.trim() && !image) throw new Error("image");
  await pool.query(
    `INSERT INTO admin_overrides (id, headline, lead, body, category, image_url, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, now())
     ON CONFLICT (id) DO UPDATE SET
       headline = EXCLUDED.headline,
       lead = EXCLUDED.lead,
       body = EXCLUDED.body,
       category = EXCLUDED.category,
       image_url = COALESCE(EXCLUDED.image_url, admin_overrides.image_url),
       updated_at = now()`,
    [
      input.id,
      input.headline.trim(),
      input.lead.trim(),
      input.body.trim(),
      input.category || "news",
      image === undefined ? null : image,
    ],
  );
  const kind = asKind(input.category);
  await pool.query(
    `UPDATE archive_items SET
       title = $2,
       lead = $3,
       body = $4,
       rewritten_title = $2,
       rewritten_lead = $3,
       rewritten_body = $4,
       rubric = $5,
       image_url = CASE WHEN $6::text IS NULL THEN image_url WHEN $6 = '' THEN NULL ELSE $6 END,
       image_clean_state = CASE WHEN $6::text IS NULL THEN image_clean_state ELSE 'none' END,
       hidden_reason = CASE WHEN hidden_reason = 'failed' THEN NULL ELSE hidden_reason END
     WHERE id = $1`,
    [input.id, input.headline.trim(), input.lead.trim(), input.body.trim(), kind, image === undefined ? null : image],
  );
}

async function overrideMap(): Promise<Map<string, ItemOverride>> {
  const pool = await readyPool();
  if (!pool) return new Map();
  const rows = await pool.query<ItemOverride>("SELECT id, headline, lead, body, category, image_url FROM admin_overrides");
  return new Map(rows.rows.map((row) => [row.id, row]));
}

function paintCity(item: CityItem, row: ItemOverride): CityItem {
  return {
    ...scrub(item),
    title: row.headline,
    lead: row.lead,
    text: row.body,
    rewrite: row.body,
    kind: asKind(row.category),
    image: row.image_url == null ? item.image : row.image_url || null,
  };
}

const SECTION = {
  water: ["zhkh", "ЖКХ"],
  power: ["zhkh", "ЖКХ"],
  road: ["transport", "Транспорт"],
  transport: ["transport", "Транспорт"],
  afisha: ["afisha", "Афиша"],
  news: ["news", "Новости"],
} as const;

export async function paintCards<T extends { id: string; title: string; lead: string; text: string }>(
  cards: T[],
): Promise<T[]> {
  const map = await overrideMap();
  return cards.map((card) => {
    const clean = {
      ...card,
      title: stripPromoTails(card.title),
      lead: stripPromoTails(card.lead),
      text: stripPromoTails(card.text),
    };
    const row = map.get(card.id);
    if (!row) return clean;
    const kind = asKind(row.category);
    const [section, kicker] = SECTION[kind];
    const image = row.image_url == null ? (card as { image?: string | null }).image : row.image_url || null;
    return {
      ...clean,
      title: row.headline,
      lead: row.lead,
      text: row.body,
      rewritten: true,
      rubric: kind,
      section,
      kicker,
      ...("image" in card ? { image } : {}),
    };
  });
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
  if (pool) {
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
  if (manual.length) {
  const seen = new Set(next.items.map((item) => item.id));
  const extra = manual.filter((item) => !seen.has(item.id));
  next = {
    ...next,
    items: [...extra, ...next.items].slice(0, 30),
    catalog: [...manual, ...(next.catalog ?? next.items).filter((item) => !manual.some((row) => row.id === item.id))],
  };
  }
  }
  const edits = await overrideMap();
  const paint = (item: CityItem) => {
    const row = edits.get(item.id);
    return row ? paintCity(item, row) : scrub(item);
  };
  return { ...next, items: next.items.map(paint), catalog: (next.catalog ?? next.items).map(paint) };
}
