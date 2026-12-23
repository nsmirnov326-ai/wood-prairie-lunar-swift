import { afishaStillOn } from "../afisha-window.ts";
import { cleanLead, normalizeHeadline, polishBody } from "../headlines.ts";
import { balanceSources } from "../source-balance.ts";
import type { EventView, NewsView } from "../digest-view.ts";
import { publicArchiveRows } from "./store.ts";
import { SOURCE_TIER } from "../dedup/config.ts";
import type { ArchiveCard } from "./map.ts";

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

/** Все сохранённые материалы. null — базы нет, страница остаётся на текущей сводке. */
export async function loadStoredFeed(now = Date.now()): Promise<StoredFeed | null> {
  const { cardsFromRows } = await import("./map.ts");
  const { readLlmSnapshot } = await import("../llm/run.ts");
  const rows = await publicArchiveRows(400);
  if (!rows) return null;
  const snapshot = await readLlmSnapshot(now);
  let cards = cardsFromRows(rows, snapshot, now);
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
