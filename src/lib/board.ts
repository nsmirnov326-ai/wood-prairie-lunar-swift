import pg from "pg";
import { sharedStore } from "./archive/store.ts";
import { readEnv } from "./env.server.ts";
import type { BusRoute } from "./bus.ts";
import { mergeRoutes } from "./bus-defaults.ts";
import { usableImage } from "./photos.ts";

export type ContactKind = "phone" | "email" | "social";
export type AdPlace = "header" | "feed" | "side";

export type PublicClassified = {
  id: string;
  category: string;
  body: string;
  contactKind: ContactKind;
  contact: string;
  createdAt: string;
};

export type AdCreative = {
  id: string;
  slot: AdPlace;
  imageUrl: string;
  link: string;
};

type Row = PublicClassified & { secret: string };
type AdRow = AdCreative & { active: boolean; startsOn: string | null; endsOn: string | null };

const memory = { ads: [] as AdRow[], notes: [] as Row[], routes: [] as BusRoute[] };
const hits = new Map<string, number[]>();

function poolOf(url: string): pg.Pool {
  const host = globalThis as unknown as { __ksBoard?: pg.Pool; __ksBoardUrl?: string };
  if (host.__ksBoard && host.__ksBoardUrl === url) return host.__ksBoard;
  host.__ksBoard = new pg.Pool({ connectionString: url, max: 1 });
  host.__ksBoardUrl = url;
  return host.__ksBoard;
}

async function db(): Promise<pg.Pool | null> {
  const url = readEnv("DATABASE_URL");
  const store = sharedStore();
  if (!url || !store) return null;
  await store.migrate();
  return poolOf(url);
}

export function boardAllowed(ip: string, now = Date.now()): boolean {
  const recent = (hits.get(ip) ?? []).filter((at) => now - at < 60_000);
  if (recent.length >= 5) {
    hits.set(ip, recent);
    return false;
  }
  recent.push(now);
  hits.set(ip, recent);
  return true;
}

function publicNote(row: Row): PublicClassified {
  return {
    id: row.id,
    category: row.category,
    body: row.body,
    contactKind: row.contactKind,
    contact: row.contactKind === "phone" ? "" : row.contact,
    createdAt: row.createdAt,
  };
}

function fresh(row: Row, now: number): boolean {
  return now - Date.parse(row.createdAt) < 30 * 24 * 60 * 60 * 1000;
}

export async function listClassifieds(now = Date.now()): Promise<PublicClassified[]> {
  const pool = await db();
  if (!pool) return memory.notes.filter((row) => fresh(row, now)).map(publicNote);
  const rows = await pool.query<{
    id: string;
    category: string;
    body: string;
    contact_kind: ContactKind;
    contact: string;
    created_at: Date;
  }>(
    `SELECT id, category, body, contact_kind, contact, created_at
     FROM classifieds
     WHERE created_at > now() - interval '30 days'
     ORDER BY created_at DESC
     LIMIT 80`,
  );
  return rows.rows.map((row) =>
    publicNote({
      id: row.id,
      category: row.category,
      body: row.body,
      contactKind: row.contact_kind,
      contact: row.contact,
      secret: row.contact,
      createdAt: row.created_at.toISOString(),
    }),
  );
}

export async function revealPhone(id: string): Promise<string | null> {
  const pool = await db();
  if (!pool) {
    const row = memory.notes.find((item) => item.id === id && item.contactKind === "phone");
    return row?.secret ?? null;
  }
  const result = await pool.query<{ contact: string }>(
    `SELECT contact FROM classifieds WHERE id = $1 AND contact_kind = 'phone' AND created_at > now() - interval '30 days'`,
    [id],
  );
  return result.rows[0]?.contact ?? null;
}

export async function addClassified(input: {
  category: string;
  body: string;
  contactKind: ContactKind;
  contact: string;
}): Promise<string> {
  const id = `ad/${crypto.randomUUID()}`;
  const pool = await db();
  if (!pool) {
    memory.notes.unshift({
      id,
      category: input.category,
      body: input.body,
      contactKind: input.contactKind,
      contact: input.contact,
      secret: input.contact,
      createdAt: new Date().toISOString(),
    });
    return id;
  }
  await pool.query(
    `INSERT INTO classifieds (id, category, body, contact_kind, contact) VALUES ($1,$2,$3,$4,$5)`,
    [id, input.category, input.body, input.contactKind, input.contact],
  );
  return id;
}

export async function deleteClassified(id: string): Promise<void> {
  memory.notes = memory.notes.filter((row) => row.id !== id);
  const pool = await db();
  if (pool) await pool.query(`DELETE FROM classifieds WHERE id = $1`, [id]);
}

function liveAd(row: AdRow, today: string): boolean {
  if (!row.active) return false;
  if (row.startsOn && today < row.startsOn) return false;
  if (row.endsOn && today > row.endsOn) return false;
  return Boolean(usableImage(row.imageUrl));
}

export async function liveAds(now = Date.now()): Promise<Partial<Record<AdPlace, AdCreative>>> {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Moscow" }).format(new Date(now));
  const pool = await db();
  const rows = pool
    ? (
        await pool.query<{
          id: string;
          slot: AdPlace;
          image_url: string;
          link: string;
          starts_on: string | null;
          ends_on: string | null;
          active: boolean;
        }>(`SELECT id, slot, image_url, link, starts_on::text, ends_on::text, active FROM ad_slots`)
      ).rows.map((row) => ({
        id: row.id,
        slot: row.slot,
        imageUrl: row.image_url,
        link: row.link,
        active: row.active,
        startsOn: row.starts_on,
        endsOn: row.ends_on,
      }))
    : memory.ads;
  const out: Partial<Record<AdPlace, AdCreative>> = {};
  for (const row of rows) {
    if (!liveAd(row, today) || out[row.slot]) continue;
    out[row.slot] = { id: row.id, slot: row.slot, imageUrl: row.imageUrl, link: row.link };
  }
  return out;
}

export async function saveAd(input: AdRow): Promise<void> {
  const image = usableImage(input.imageUrl);
  if (!image) throw new Error("image");
  const next = { ...input, imageUrl: image };
  memory.ads = memory.ads.filter((row) => row.id !== next.id);
  memory.ads.push(next);
  const pool = await db();
  if (!pool) return;
  await pool.query(
    `INSERT INTO ad_slots (id, slot, image_url, link, starts_on, ends_on, active)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (id) DO UPDATE SET
       slot = EXCLUDED.slot, image_url = EXCLUDED.image_url, link = EXCLUDED.link,
       starts_on = EXCLUDED.starts_on, ends_on = EXCLUDED.ends_on, active = EXCLUDED.active`,
    [next.id, next.slot, next.imageUrl, next.link, next.startsOn, next.endsOn, next.active],
  );
}

export async function setPhoto(id: string, image: string): Promise<void> {
  const url = usableImage(image);
  if (!url) throw new Error("image");
  const pool = await db();
  if (!pool) throw new Error("store");
  await pool.query(`UPDATE archive_items SET image_url = $2 WHERE id = $1`, [id, url]);
}

const SECTION_LABEL: Record<string, string> = {
  news: "Новости",
  water: "ЖКХ",
  power: "ЖКХ",
  road: "Дороги",
  transport: "Транспорт",
  afisha: "Афиша",
  zhkh: "ЖКХ",
};

export function deskStatus(row: {
  hidden: string;
  rewritten: boolean;
  source: string;
  imageState: string | null;
}): string {
  if (row.hidden === "failed") return "пересказ не вышел";
  if (row.hidden) return "скрыто";
  if (row.imageState === "pending") return "чистится фото";
  if (row.imageState === "failed") return "фото не очистилось";
  if (!row.rewritten && row.source !== "krasno") return "ждёт пересказ";
  return "видно";
}

export function deskJunk(title: string): boolean {
  const text = title.trim();
  if (text.length < 3) return true;
  if (/^https?:\/\//i.test(text)) return true;
  if (/^(сообщение|без названия|скрыто)$/i.test(text)) return true;
  return false;
}

export async function deskItems(): Promise<
  {
    id: string;
    title: string;
    section: string;
    sectionLabel: string;
    at: string | null;
    status: string;
    source: string;
    imageShow: string;
    imageState: string;
    eventDate: string | null;
  }[]
> {
  const pool = await db();
  if (!pool) return [];
  const rows = await pool.query<{
    id: string;
    title: string;
    rubric: string;
    published_at: Date | null;
    rewritten: boolean;
    hidden: string;
    source: string;
    source_title: string;
    image_show: string | null;
    image_clean_state: string | null;
    event_date: string | null;
  }>(
    `SELECT id,
            COALESCE(NULLIF(rewritten_title, ''), NULLIF(title, ''), '') AS title,
            rubric, published_at,
            to_char(event_date, 'YYYY-MM-DD') AS event_date,
            COALESCE(rewritten_body, '') <> '' AS rewritten,
            COALESCE(hidden_reason, '') AS hidden,
            source, COALESCE(NULLIF(source_title, ''), source) AS source_title,
            image_show, image_clean_state
     FROM archive_items
     WHERE id NOT IN (SELECT id FROM admin_deleted)
     ORDER BY published_at DESC NULLS LAST
     LIMIT 200`,
  );
  return rows.rows
    .filter((row) => !deskJunk(row.title))
    .map((row) => ({
      id: row.id,
      title: row.title,
      section: row.rubric,
      sectionLabel: SECTION_LABEL[row.rubric] ?? "Новости",
      at: row.published_at ? row.published_at.toISOString().slice(0, 10) : null,
      status: deskStatus({
        hidden: row.hidden,
        rewritten: row.rewritten,
        source: row.source,
        imageState: row.image_clean_state,
      }),
      source: row.source_title,
      imageShow: row.image_show ?? "clean",
      imageState: row.image_clean_state ?? "",
      eventDate: row.event_date,
    }));
}

export async function setEventDate(id: string, date: string): Promise<void> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("date");
  const pool = await db();
  if (!pool) throw new Error("store");
  await pool.query(
    `UPDATE archive_items SET event_date = $2::date WHERE id = $1 AND rubric = 'afisha'`,
    [id, date],
  );
}

export async function setHidden(id: string, hidden: boolean): Promise<void> {
  const pool = await db();
  if (!pool) throw new Error("store");
  await pool.query(`UPDATE archive_items SET hidden_reason = $2 WHERE id = $1`, [id, hidden ? "admin" : null]);
}

function asRoute(value: unknown): BusRoute | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<BusRoute>;
  if (!row.id || !row.number) return null;
  return {
    id: String(row.id),
    number: String(row.number),
    name: String(row.name ?? ""),
    forward: Array.isArray(row.forward) ? row.forward : [],
    back: Array.isArray(row.back) ? row.back : [],
    weekday: Array.isArray(row.weekday) ? row.weekday : [],
    weekend: Array.isArray(row.weekend) ? row.weekend : [],
    travelTime: typeof row.travelTime === "string" ? row.travelTime : undefined,
    intervalWeekday: typeof row.intervalWeekday === "string" ? row.intervalWeekday : undefined,
    intervalWeekend: typeof row.intervalWeekend === "string" ? row.intervalWeekend : undefined,
    hours: typeof row.hours === "string" ? row.hours : undefined,
    note: typeof row.note === "string" ? row.note : undefined,
    weekdayBack: Array.isArray(row.weekdayBack) ? row.weekdayBack : undefined,
    weekendBack: Array.isArray(row.weekendBack) ? row.weekendBack : undefined,
    forwardLabel: typeof row.forwardLabel === "string" ? row.forwardLabel : undefined,
    backLabel: typeof row.backLabel === "string" ? row.backLabel : undefined,
  };
}

export async function listRoutes(): Promise<BusRoute[]> {
  const pool = await db();
  if (!pool) return mergeRoutes(memory.routes);
  const rows = await pool.query<{ payload: BusRoute }>(
    `SELECT payload FROM bus_routes ORDER BY (payload->>'number')`,
  );
  return mergeRoutes(rows.rows.map((row) => asRoute(row.payload)).filter((row): row is BusRoute => Boolean(row)));
}

export async function getRoute(id: string): Promise<BusRoute | null> {
  return (await listRoutes()).find((route) => route.id === id) ?? null;
}

export async function saveRoute(route: BusRoute): Promise<void> {
  const clean = asRoute(route);
  if (!clean) throw new Error("route");
  memory.routes = memory.routes.filter((item) => item.id !== clean.id);
  memory.routes.push(clean);
  const pool = await db();
  if (!pool) return;
  await pool.query(
    `INSERT INTO bus_routes (id, payload) VALUES ($1, $2::jsonb)
     ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = now()`,
    [clean.id, JSON.stringify(clean)],
  );
}

export async function deleteRoute(id: string): Promise<void> {
  memory.routes = memory.routes.filter((item) => item.id !== id);
  const pool = await db();
  if (pool) await pool.query(`DELETE FROM bus_routes WHERE id = $1`, [id]);
}

export async function requeue(id: string): Promise<void> {
  const pool = await db();
  if (!pool) throw new Error("store");
  await pool.query(
    `UPDATE archive_items
     SET rewritten_title = NULL, rewritten_lead = NULL, rewritten_body = NULL,
         rewrite_attempts = 0, hidden_reason = NULL
     WHERE id = $1`,
    [id],
  );
}
