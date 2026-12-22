import { afishaStillOn } from "../afisha-window.ts";
import { cleanLead, normalizeHeadline, polishBody } from "../headlines.ts";
import { balanceSources } from "../source-balance.ts";
import type { EventView, NewsView } from "../digest-view.ts";
import { publicArchiveRows } from "./store.ts";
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
    events: visible
      .filter((card) => card.section === "afisha" && afishaOnFeed(card, now))
      .map(eventOf)
      .sort((a, b) => a.sort.localeCompare(b.sort) || a.id.localeCompare(b.id)),
  };
}
