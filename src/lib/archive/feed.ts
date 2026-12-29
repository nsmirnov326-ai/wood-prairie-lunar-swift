import { afishaStillOn } from "../afisha-window.ts";
import { cleanLead, normalizeHeadline, polishBody } from "../headlines.ts";
import { balanceSources } from "../source-balance.ts";
import type { EventView, NewsView } from "../digest-view.ts";
import { publicArchiveRows } from "./store.ts";
import { SOURCE_TIER } from "../dedup/config.ts";
import type { ArchiveCard, StoredArchiveRow } from "./map.ts";

export type StoredFeed = {
  home: NewsView[];
  notices: NewsView[];
  events: EventView[];
};

function newsOf(card: ArchiveCard): NewsView {
  const section = card.section === "zhkh" || card.section === "transport" || card.section === "afisha" ? card.section : "news";
  return {
    id: card.id,
    title: normalizeHeadline(card.title),
    lead: cleanLead(card.lead),
    text: polishBody(card.text, card.lead),
    at: card.at ?? "",
    when: card.when,
    section,
    kicker: card.kicker,
    icon: card.icon,
    color: card.color,
    sourceTitle: card.sourceTitle,
    href: card.href,
    external: false,
    image: card.image,
    also: card.also,
  };
}

export function afishaOnFeed(card: { section: string; eventDate: string | null; at: string | null }, now: number): boolean {
  return card.section !== "afisha" || afishaStillOn(card.eventDate, card.at, now);
}

export function eventOf(card: ArchiveCard): EventView {
  const date = card.eventDate;
  const stamp = date ? `${date}T12:00:00Z` : null;
  const day = stamp
    ? new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", day: "numeric" }).format(new Date(stamp))
    : "Дата уточняется";
  const month = stamp
    ? new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", month: "short" }).format(new Date(stamp))
    : "";
  return {
    id: card.id,
    title: normalizeHeadline(card.title),
    day,
    month,
    weekday: null,
    time: card.eventTime,
    place: card.venue,
    price: card.price,
    age: null,
    href: card.href,
    external: false,
    sourceTitle: card.sourceTitle,
    also: card.also,
    image: card.image,
    sort: date ?? "9999-99-99",
  };
}

function venueKey(value: string | null): string {
  return (value ?? "")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^a-zа-я0-9]+/gi, " ")
    .trim();
}

function minutesOf(value: string | null): number | null {
  const match = value?.match(/(\d{1,2}):(\d{2})/);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function sameSlot(left: ArchiveCard, right: ArchiveCard): boolean {
  if (!left.eventDate || left.eventDate !== right.eventDate) return false;
  const venue = venueKey(left.venue);
  if (!venue || venue !== venueKey(right.venue)) return false;
  const a = minutesOf(left.eventTime);
  const b = minutesOf(right.eventTime);
  if (a == null || b == null) return a == null && b == null;
  return Math.abs(a - b) <= 45;
}

function sourceTier(card: ArchiveCard): number {
  const source = card.id.split("/")[0] ?? "";
  return SOURCE_TIER[source] ?? 0;
}

export function publicAfisha(card: ArchiveCard, now: number): boolean {
  return card.section === "afisha" && Boolean(card.eventDate) && afishaOnFeed(card, now);
}

/** Одинаковые дата, время и место — одна карточка. Площадка важнее городского канала. */
export function collapseAfisha(cards: ArchiveCard[]): ArchiveCard[] {
  const kept: ArchiveCard[] = [];
  for (const card of cards) {
    const index = kept.findIndex((other) => sameSlot(card, other));
    if (index < 0) {
      kept.push(card);
      continue;
    }
    if (sourceTier(card) > sourceTier(kept[index]!)) kept[index] = card;
  }
  return kept;
}


function normUrl(value: string | null | undefined): string {
  return (value ?? "").trim().replace(/\/+$/, "").toLowerCase();
}

function rowAlsoUrls(row: StoredArchiveRow): string[] {
  if (!Array.isArray(row.also_reported)) return [];
  const out: string[] = [];
  for (const entry of row.also_reported) {
    if (!entry || typeof entry !== "object") continue;
    const url = normUrl((entry as { url?: unknown }).url as string | undefined);
    if (url) out.push(url);
  }
  return out;
}

function rowPublishedMs(row: StoredArchiveRow): number {
  const raw = row.published_at instanceof Date ? row.published_at.getTime() : Date.parse(String(row.published_at ?? ""));
  return Number.isFinite(raw) ? raw : Number.MAX_SAFE_INTEGER;
}

/**
 * Убирает из публичной ленты поглощённые дубли:
 * 1) если ссылка записи B уже есть в also_reported у записи A;
 * 2) если две записи имеют один и тот же cluster_id (при dedup_stage !== "none").
 * При взаимной ссылке или равных условиях остаётся одна запись — публикации не теряются.
 */
export function dedupeStoredRows(rows: StoredArchiveRow[]): StoredArchiveRow[] {
  if (rows.length <= 1) return rows;

  const urlToIds = new Map<string, string[]>();
  const alsoById = new Map<string, Set<string>>();
  for (const row of rows) {
    const u = normUrl(row.url);
    if (u) {
      const list = urlToIds.get(u) ?? [];
      list.push(row.id);
      urlToIds.set(u, list);
    }
    alsoById.set(row.id, new Set(rowAlsoUrls(row)));
  }

  const dropped = new Set<string>();
  const byId = new Map(rows.map((r) => [r.id, r]));

  for (const row of rows) {
    if (dropped.has(row.id)) continue;
    const absorbedUrls = alsoById.get(row.id);
    if (!absorbedUrls || !absorbedUrls.size) continue;
    const selfUrl = normUrl(row.url);
    for (const url of absorbedUrls) {
      const targets = urlToIds.get(url);
      if (!targets) continue;
      for (const targetId of targets) {
        if (targetId === row.id || dropped.has(targetId)) continue;
        const targetAlso = alsoById.get(targetId);
        const mutual = Boolean(selfUrl && targetAlso?.has(selfUrl));
        if (mutual) {
          const other = byId.get(targetId)!;
          if (rowPublishedMs(other) < rowPublishedMs(row)) {
            dropped.add(row.id);
            break;
          }
        }
        dropped.add(targetId);
      }
      if (dropped.has(row.id)) break;
    }
  }

  // Страховка по одинаковому cluster_id, если дедупликатор уже объединял их в кластер.
  const clusterWinner = new Map<string, StoredArchiveRow>();
  for (const row of rows) {
    if (dropped.has(row.id)) continue;
    const stage = (row.dedup_stage ?? "").trim();
    const cid = (row.cluster_id ?? "").trim();
    if (!cid || !stage || stage === "none") continue;
    const prev = clusterWinner.get(cid);
    if (!prev) {
      clusterWinner.set(cid, row);
      continue;
    }
    const prevAlso = alsoById.get(prev.id)?.size ?? 0;
    const currAlso = alsoById.get(row.id)?.size ?? 0;
    const preferCurrent =
      currAlso > prevAlso ||
      (currAlso === prevAlso && rowPublishedMs(row) < rowPublishedMs(prev));
    if (preferCurrent) {
      dropped.add(prev.id);
      clusterWinner.set(cid, row);
    } else {
      dropped.add(row.id);
    }
  }

  return rows.filter((row) => !dropped.has(row.id));
}

/** Все сохранённые материалы. null — базы нет, страница остаётся на текущей сводке. */
export async function loadStoredFeed(now = Date.now()): Promise<StoredFeed | null> {
  const { cardsFromRows } = await import("./map.ts");
  const { readLlmSnapshot } = await import("../llm/run.ts");
  const rows = await publicArchiveRows(400);
  if (!rows) return null;
  const snapshot = await readLlmSnapshot(now);
  const uniqueRows = dedupeStoredRows(rows);
  let cards = cardsFromRows(uniqueRows, snapshot, now);
  try {
    const { paintCards } = await import("../admin/store.ts");
    cards = await paintCards(cards);
  } catch {
    // Правки необязательны.
  }
  const visible = cards.filter((card) => card.rewritten || card.sourceTitle === "Красноармейск Сегодня");
  const open = visible.filter((card) => afishaOnFeed(card, now));
  const news = open.map(newsOf);
  const dated = [...news].sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.id.localeCompare(b.id));
  return {
    home: balanceSources(dated),
    notices: dated.filter((item) => item.section === "zhkh"),
    events: collapseAfisha(
      visible.filter((card) => publicAfisha(card, now)),
    )
      .map(eventOf)
      .sort((a, b) => a.sort.localeCompare(b.sort) || a.id.localeCompare(b.id)),
  };
}
