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
  eventDate?: string;
  eventTime?: string;
  venue?: string;
  address?: string;
  price?: string;
  organizerUrl?: string;
  zhkhKind?: string;
  places?: string;
};

export type DeskFields = {
  eventDate: string;
  eventTime: string;
  venue: string;
  address: string;
  price: string;
  organizerUrl: string;
  zhkhKind: string;
  places: string;
};

export function rubricFor(category: string, zhkhKind = ""): Kind {
  if (category === "zhkh" || category === "жкх") return zhkhKind === "power" ? "power" : "water";
  return asKind(category);
}

function outageType(zhkhKind: string): "water" | "power" | "heat" | null {
  if (zhkhKind === "power") return "power";
  if (zhkhKind === "heat") return "heat";
  if (zhkhKind === "water") return "water";
  return null;
}

export function outagesFor(input: { category: string; zhkhKind?: string; places?: string; headline: string }): unknown[] {
  if (input.category !== "zhkh" && input.category !== "жкх") return [];
  const type = outageType(input.zhkhKind || "water");
  if (!type) return [];
  const places = (input.places ?? "")
    .split(/[,;\n]/)
    .map((part) => part.trim())
    .filter(Boolean);
  return [{ type, dates: [], timeFrom: null, timeTo: null, places, title: input.headline.trim() }];
}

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
  const rubric = rubricFor(input.category, input.zhkhKind);
  const organizer = input.organizerUrl?.trim() || "";
  if (organizer && !/^https?:\/\//i.test(organizer)) throw new Error("link");
  const url = input.category === "afisha" ? organizer : `https://krasno.local/${id}`;
  const places = (input.places ?? input.address ?? "").trim();
  await pool.query(
    `INSERT INTO archive_items (
       id, source, source_title, url, title, lead, body, rubric, published_at,
       image_url, fingerprint, first_seen, last_seen, rewritten_title, rewritten_lead, rewritten_body, image_clean_state,
       event_date, event_time, venue, price, address, outages
     ) VALUES (
       $1, 'krasno', 'Красноармейск Сегодня', $8, $2, $3, $4, $5, $6, $7, $1, $6, $6, $2, $3, $4, 'none',
       $9::date, $10, $11, $12, $13, $14::jsonb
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
       url = EXCLUDED.url,
       event_date = EXCLUDED.event_date,
       event_time = EXCLUDED.event_time,
       venue = EXCLUDED.venue,
       price = EXCLUDED.price,
       address = EXCLUDED.address,
       outages = EXCLUDED.outages,
       last_seen = EXCLUDED.last_seen
     WHERE archive_items.source = 'krasno'`,
    [
      id,
      input.headline.trim(),
      input.lead.trim(),
      text || input.headline.trim(),
      rubric,
      at,
      image,
      url,
      input.category === "afisha" && input.eventDate ? input.eventDate : null,
      input.eventTime?.trim() || null,
      input.venue?.trim() || null,
      input.price?.trim() || null,
      places || null,
      JSON.stringify(outagesFor({ category: input.category, zhkhKind: input.zhkhKind, places, headline: input.headline })),
    ],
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
  event_date?: string | null;
  event_time?: string | null;
  venue?: string | null;
  address?: string | null;
  price?: string | null;
  organizer_url?: string | null;
  zhkh_kind?: string | null;
  places?: string | null;
};

export async function saveOverride(input: ItemOverride): Promise<void> {
  const pool = await readyPool();
  if (!pool) throw new Error("архив не подключён");
  const image = input.image_url === undefined ? undefined : input.image_url?.trim() ? usableImage(input.image_url) : "";
  if (input.image_url?.trim() && !image) throw new Error("image");
  const organizer = input.organizer_url?.trim() || "";
  if (organizer && !/^https?:\/\//i.test(organizer)) throw new Error("link");
  await pool.query(
    `INSERT INTO admin_overrides (
       id, headline, lead, body, category, image_url, updated_at,
       event_date, event_time, venue, address, price, organizer_url, zhkh_kind, places
     ) VALUES ($1, $2, $3, $4, $5, $6, now(), $7, $8, $9, $10, $11, $12, $13, $14)
     ON CONFLICT (id) DO UPDATE SET
       headline = EXCLUDED.headline,
       lead = EXCLUDED.lead,
       body = EXCLUDED.body,
       category = EXCLUDED.category,
       image_url = COALESCE(EXCLUDED.image_url, admin_overrides.image_url),
       event_date = EXCLUDED.event_date,
       event_time = EXCLUDED.event_time,
       venue = EXCLUDED.venue,
       address = EXCLUDED.address,
       price = EXCLUDED.price,
       organizer_url = EXCLUDED.organizer_url,
       zhkh_kind = EXCLUDED.zhkh_kind,
       places = EXCLUDED.places,
       updated_at = now()`,
    [
      input.id,
      input.headline.trim(),
      input.lead.trim(),
      input.body.trim(),
      input.category || "news",
      image === undefined ? null : image,
      input.event_date?.trim() || null,
      input.event_time?.trim() || null,
      input.venue?.trim() || null,
      input.address?.trim() || input.places?.trim() || null,
      input.price?.trim() || null,
      organizer || null,
      input.zhkh_kind?.trim() || null,
      input.places?.trim() || null,
    ],
  );
  const kind = rubricFor(input.category, input.zhkh_kind ?? "");
  const places = input.places?.trim() || input.address?.trim() || "";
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
       hidden_reason = CASE WHEN hidden_reason = 'failed' THEN NULL ELSE hidden_reason END,
       event_date = CASE WHEN $7::text IS NULL OR $7 = '' THEN event_date ELSE $7::date END,
       event_time = COALESCE($8, event_time),
       venue = COALESCE($9, venue),
       address = COALESCE($10, address),
       price = COALESCE($11, price),
       url = CASE WHEN $12::text IS NULL OR $12 = '' THEN url ELSE $12 END,
       outages = CASE WHEN $13::jsonb = '[]'::jsonb THEN outages ELSE $13::jsonb END
     WHERE id = $1`,
    [
      input.id,
      input.headline.trim(),
      input.lead.trim(),
      input.body.trim(),
      kind,
      image === undefined ? null : image,
      input.category === "afisha" ? input.event_date?.trim() || "" : "",
      input.event_time?.trim() || null,
      input.venue?.trim() || null,
      input.address?.trim() || places || null,
      input.price?.trim() || null,
      input.category === "afisha" ? organizer || null : null,
      JSON.stringify(outagesFor({ category: input.category, zhkhKind: input.zhkh_kind ?? "", places, headline: input.headline })),
    ],
  );
}

async function overrideMap(): Promise<Map<string, ItemOverride>> {
  const pool = await readyPool();
  if (!pool) return new Map();
  const rows = await pool.query<ItemOverride>(
    `SELECT id, headline, lead, body, category, image_url, event_date, event_time, venue, address, price, organizer_url, zhkh_kind, places
     FROM admin_overrides`,
  );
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
    const kind = rubricFor(row.category, row.zhkh_kind ?? "");
    const [section, kicker] = SECTION[kind];
    const image = row.image_url == null ? (card as { image?: string | null }).image : row.image_url || null;
    const desk = card as {
      image?: string | null;
      eventDate?: string | null;
      eventTime?: string | null;
      venue?: string | null;
      address?: string | null;
      price?: string | null;
      sourceUrl?: string;
    };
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
      ...("eventDate" in card ? { eventDate: row.event_date || desk.eventDate || null } : {}),
      ...("eventTime" in card ? { eventTime: row.event_time || desk.eventTime || null } : {}),
      ...("venue" in card ? { venue: row.venue || desk.venue || null } : {}),
      ...("address" in card ? { address: row.address || row.places || desk.address || null } : {}),
      ...("price" in card ? { price: row.price || desk.price || null } : {}),
      ...("sourceUrl" in card && row.organizer_url ? { sourceUrl: row.organizer_url } : {}),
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
  const painted = { ...next, items: next.items.map(paint), catalog: (next.catalog ?? next.items).map(paint) };
  if (!pool) return painted;
  const zhkh = await pool.query<{
    id: string;
    title: string;
    url: string;
    source: string;
    outages: unknown;
    places: string | null;
    zhkh_kind: string | null;
    rubric: string;
  }>(
    `SELECT a.id, COALESCE(o.headline, a.title) AS title, a.url, a.source, a.outages,
            COALESCE(o.places, a.address) AS places, o.zhkh_kind, a.rubric
     FROM archive_items a
     LEFT JOIN admin_overrides o ON o.id = a.id
     WHERE a.id NOT IN (SELECT id FROM admin_deleted)
       AND (a.source = 'krasno' OR o.id IS NOT NULL)
       AND a.rubric IN ('water', 'power')`,
  );
  const extra = zhkh.rows.flatMap((row) => {
    const stored = Array.isArray(row.outages) ? row.outages : [];
    const kind = row.zhkh_kind || (row.rubric === "power" ? "power" : "water");
    const type = kind === "power" ? ("power" as const) : kind === "heat" ? ("heat" as const) : kind === "clean" ? null : ("water" as const);
    if (!type) return [];
    const places = (row.places ?? "")
      .split(/[,;\n]/)
      .map((part) => part.trim())
      .filter(Boolean);
    const base = stored[0] && typeof stored[0] === "object" ? (stored[0] as Record<string, unknown>) : {};
    return [
      {
        type,
        dates: Array.isArray(base.dates) ? (base.dates as string[]) : [],
        timeFrom: typeof base.timeFrom === "string" ? base.timeFrom : null,
        timeTo: typeof base.timeTo === "string" ? base.timeTo : null,
        places: places.length ? places : Array.isArray(base.places) ? (base.places as string[]) : [],
        title: row.title,
        url: row.url,
        source: row.source,
        alsoReported: [],
        dedup: { clusterId: row.id, stage: "none" as const, score: 1, borderline: false },
      },
    ];
  });
  if (!extra.length) return painted;
  const seen = new Set(painted.outages.map((row) => `${row.url}|${row.type}`));
  return {
    ...painted,
    outages: [...painted.outages, ...extra.filter((row) => !seen.has(`${row.url}|${row.type}`))],
  };
}
