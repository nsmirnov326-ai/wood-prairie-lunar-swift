import { archiveHref } from "./archive/query.ts";
import { cleanLead, normalizeHeadline } from "./headlines.ts";
import { usableImage } from "./photos.ts";
import {
  shownHeadline,
  type CityDigest,
  type CityItem,
  type DigestAfisha,
  type DigestOutage,
} from "./city-feed.ts";
import { ARTICLES, EVENTS, OUTAGES, type SectionId } from "./content.ts";
import { formatTicketPrice } from "./extract/price.ts";

/** Подпись пустого блока отключений. Её и показывает страница, когда сводка живая, а плана нет. */
export const EMPTY_OUTAGES = "Плановых отключений не заявлено";
export const EMPTY_EVENTS = "Анонсов в лентах нет.";

const MOSCOW = "Europe/Moscow";

export type PageOrigin = "live" | "cache" | "static";
export type IconName = "drop" | "bolt" | "road" | "bus" | "cal" | "note" | "book" | "news" | "home";
export type FeedSection = "news" | "zhkh" | "transport" | "afisha";

export type NewsView = {
  id: string;
  title: string;
  lead: string;
  text: string;
  at: string;
  when: string;
  section: FeedSection;
  kicker: string;
  icon: IconName;
  color: string;
  sourceTitle: string;
  href: string | null;
  external: boolean;
  image: string | null;
  also: string;
};

export type OutageView = {
  id: string;
  title: string;
  place: string | null;
  when: string | null;
  time: string | null;
  note: string | null;
  href: string | null;
  external: boolean;
  sourceTitle: string;
  also: string;
  image: string | null;
  icon: IconName;
  color: string;
};

export type EventView = {
  id: string;
  title: string;
  day: string;
  month: string;
  weekday: string | null;
  time: string | null;
  place: string | null;
  price: string | null;
  age: string | null;
  href: string | null;
  external: boolean;
  sourceTitle: string;
  also: string;
  image: string | null;
  sort: string;
};

export type SlotLine = {
  state: "yes" | "no" | "unknown";
  line: string;
  url?: string;
  lines?: { text: string; href?: string }[];
};

export type PageBundle = {
  origin: PageOrigin;
  updatedAt: string | null;
  dropped: number;
  banner: string;
  issueLabel: string;
  issueNo: number;
  news: NewsView[];
  slots: { water: SlotLine; power: SlotLine; road: SlotLine };
  outages: OutageView[];
  notices: NewsView[];
  events: EventView[];
  emptyOutages: string;
  emptyEvents: string;
};

const KIND_STYLE: Record<
  string,
  { kicker: string; icon: IconName; color: string; section: FeedSection }
> = {
  water: { kicker: "ЖКХ", icon: "drop", color: "#1E3A52", section: "zhkh" },
  power: { kicker: "ЖКХ", icon: "bolt", color: "#9A6B1E", section: "zhkh" },
  road: { kicker: "Дороги", icon: "road", color: "#B8432F", section: "transport" },
  transport: { kicker: "Транспорт", icon: "bus", color: "#1E3A52", section: "transport" },
  afisha: { kicker: "Афиша", icon: "cal", color: "#1A2330", section: "afisha" },
  news: { kicker: "Новости", icon: "news", color: "#1E3A52", section: "news" },
};

const ARTICLE_STYLE: Record<SectionId, { icon: IconName; color: string; section: FeedSection }> = {
  news: { icon: "news", color: "#1E3A52", section: "news" },
  zhkh: { icon: "drop", color: "#1E3A52", section: "zhkh" },
  transport: { icon: "bus", color: "#1E3A52", section: "transport" },
  afisha: { icon: "cal", color: "#1A2330", section: "afisha" },
  city: { icon: "home", color: "#9A6B1E", section: "news" },
};

const ZHKH_TYPES = new Set(["water", "power", "heat", "gas"]);

export function sourceImage(value: string | null | undefined): string | null {
  return usableImage(value);
}

export function alsoLine(
  sourceTitle: string,
  reported: readonly { source: string }[] | null | undefined,
): string {
  const names: string[] = [];
  for (const entry of reported ?? []) {
    const name = entry.source.trim();
    if (!name || name === sourceTitle || names.includes(name)) continue;
    names.push(name);
  }
  return names.length ? `Также писали: ${names.join(", ")}` : "";
}

export function moscowStamp(now: number): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: MOSCOW,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(now));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
  let hour = get("hour");
  if (hour === "24") hour = "00";
  return `${get("year")}-${get("month")}-${get("day")}T${hour.padStart(2, "0")}:${get("minute").padStart(2, "0")}`;
}

export function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + days));
  return dt.toISOString().slice(0, 10);
}

function dayOfYear(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  const start = Date.UTC(y ?? 1970, 0, 1);
  const current = Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1);
  return Math.floor((current - start) / 86_400_000) + 1;
}

function issueLabel(now: number): { issueLabel: string; issueNo: number } {
  const label = new Intl.DateTimeFormat("ru-RU", {
    timeZone: MOSCOW,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(now));
  const ymd = moscowStamp(now).slice(0, 10);
  return {
    issueLabel: label ? label.charAt(0).toUpperCase() + label.slice(1) : label,
    issueNo: dayOfYear(ymd),
  };
}

function moscowDayLabel(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: MOSCOW,
    day: "numeric",
    month: "long",
  }).format(new Date(ms));
}

function dayWord(ymd: string, today: string): string {
  if (ymd === today) return "Сегодня";
  if (ymd === addDaysYmd(today, 1)) return "Завтра";
  const ms = Date.parse(`${ymd}T12:00:00+03:00`);
  if (Number.isNaN(ms)) return "";
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: MOSCOW,
    day: "numeric",
    month: "long",
  }).format(new Date(ms));
}

function eventParts(ymd: string): { day: string; month: string; weekday: string } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const date = new Date(`${ymd}T12:00:00+03:00`);
  if (Number.isNaN(date.getTime())) return null;
  return {
    day: new Intl.DateTimeFormat("ru-RU", { timeZone: MOSCOW, day: "numeric" }).format(date),
    month: new Intl.DateTimeFormat("ru-RU", { timeZone: MOSCOW, month: "short" })
      .format(date)
      .replace(".", ""),
    weekday: new Intl.DateTimeFormat("ru-RU", { timeZone: MOSCOW, weekday: "long" }).format(date),
  };
}

function validHm(value: string | null | undefined): string | null {
  if (!value || !/^\d{2}:\d{2}$/.test(value)) return null;
  return value;
}

function prettyTime(value: string | null): string | null {
  const hm = validHm(value);
  if (!hm) return null;
  return hm.replace(/^0(\d)/, "$1");
}

export function clockLabel(from: string | null, to: string | null): string | null {
  const start = prettyTime(from);
  const end = prettyTime(to);
  if (start && end) return `${start}–${end}`;
  if (start) return `с ${start}`;
  if (end) return `до ${end}`;
  return null;
}

export function eventMeta(
  event: Pick<EventView, "weekday" | "time" | "place" | "price" | "age">,
): string {
  return [event.weekday, event.time, event.place, event.price, event.age]
    .filter((part): part is string => Boolean(part))
    .join(", ");
}

export function outageWhen(outage: Pick<OutageView, "when" | "time">): string {
  return [outage.when, outage.time].filter((part): part is string => Boolean(part)).join(", ");
}

function bannerOf(origin: PageOrigin, _dropped: number): string {
  if (origin === "static") return "Демо-выпуск, факты учебные";
  if (origin === "cache") return "Сохранённый выпуск";
  return "Городской выпуск";
}

function windowOf(
  date: string,
  from: string | null,
  to: string | null,
): { start: string; end: string } {
  const startTime = validHm(from) ?? "00:00";
  const endTime = validHm(to);
  if (validHm(from) && endTime && endTime <= startTime) {
    return { start: `${date}T${startTime}`, end: `${addDaysYmd(date, 1)}T${endTime}` };
  }
  if (!validHm(from) && endTime) return { start: `${date}T00:00`, end: `${date}T${endTime}` };
  if (validHm(from) && !endTime)
    return { start: `${date}T${startTime}`, end: `${addDaysYmd(date, 1)}T00:00` };
  if (validHm(from) && endTime) return { start: `${date}T${startTime}`, end: `${date}T${endTime}` };
  return { start: `${date}T00:00`, end: `${addDaysYmd(date, 1)}T00:00` };
}

function outageLook(
  type: string,
  heading: string,
): { title: string; icon: IconName; color: string } {
  const blob = heading.toLowerCase().replace(/ё/g, "е");
  if (type === "power") return { title: "Свет", icon: "bolt", color: "#9A6B1E" };
  if (type === "heat") return { title: "Тепло", icon: "drop", color: "#B8432F" };
  if (type === "gas") return { title: "Газ", icon: "bolt", color: "#9A6B1E" };
  if (type === "road") return { title: "Дорога", icon: "road", color: "#B8432F" };
  if (/горяч|гвс/.test(blob)) return { title: "Горячая вода", icon: "drop", color: "#B8432F" };
  if (/холодн|хвс/.test(blob)) return { title: "Холодная вода", icon: "drop", color: "#1E3A52" };
  return { title: "Вода", icon: "drop", color: "#1E3A52" };
}

function placeOf(places: string[]): string | null {
  const clean = [...new Set(places.map((place) => place.trim()).filter(Boolean))];
  return clean.length ? clean.join(", ") : null;
}

function noteOf(heading: string, title: string): string | null {
  const flat = heading.replace(/\s+/g, " ").trim();
  if (!flat || flat.toLowerCase() === title.toLowerCase()) return null;
  return flat;
}

function storyLinks(digest: CityDigest): Map<string, string> {
  const links = new Map<string, string>();
  for (const item of [...(digest.catalog ?? []), ...digest.items]) {
    if (item.url && item.id && !links.has(item.url)) links.set(item.url, item.id);
  }
  return links;
}

function storyHref(url: string, links: Map<string, string>): string | null {
  const id = url ? links.get(url) : undefined;
  return id ? archiveHref(id) : null;
}

function slotHref(slot: SlotLine, links: Map<string, string>): SlotLine {
  if (!slot.url) return slot;
  const href = storyHref(slot.url, links);
  return href ? { ...slot, url: href } : { ...slot, url: undefined };
}

function mapNews(item: CityItem): NewsView {
  const style = KIND_STYLE[item.kind] ?? KIND_STYLE.news;
  const title = normalizeHeadline(item.rewrite?.trim() ? item.title : shownHeadline(item.title, item.text));
  return {
    id: item.id,
    title,
    lead: cleanLead(item.lead),
    text: item.text,
    at: item.at,
    when: moscowDayLabel(item.at),
    section: style.section,
    kicker: style.kicker,
    icon: style.icon,
    color: style.color,
    sourceTitle: item.sourceTitle,
    href: archiveHref(item.id, title),
    external: false,
    image: sourceImage(item.image),
    also: alsoLine(item.sourceTitle, item.alsoReported),
  };
}

function mapOutage(
  outage: DigestOutage,
  nowKey: string,
  imageByUrl: Map<string, string | null>,
  titleByUrl: Map<string, string>,
  titleBySource: Map<string, string>,
  links: Map<string, string>,
): { view: OutageView; rank: number; key: string } | "drop" {
  if (!ZHKH_TYPES.has(outage.type)) return "drop";
  const sourceTitle =
    titleByUrl.get(outage.url) || titleBySource.get(outage.source) || outage.source;
  const look = outageLook(outage.type, outage.title);
  const today = nowKey.slice(0, 10);
  const dates = [
    ...new Set(outage.dates.filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date))),
  ].sort();
  let rank = 2;
  let key = "9999-99-99T99:99";
  let when: string | null = null;
  if (dates.length) {
    let best: { rank: number; key: string; when: string } | null = null;
    for (const date of dates) {
      const win = windowOf(date, outage.timeFrom, outage.timeTo);
      if (win.end <= nowKey) continue;
      const current = win.start <= nowKey;
      const next = {
        rank: current ? 0 : 1,
        key: current ? win.end : win.start,
        when: current ? "Сегодня" : dayWord(date, today),
      };
      if (!best || next.rank < best.rank || (next.rank === best.rank && next.key < best.key))
        best = next;
    }
    if (!best) return "drop";
    rank = best.rank;
    key = best.key;
    when = best.when || null;
  }
  const time = clockLabel(outage.timeFrom, outage.timeTo);
  return {
    rank,
    key,
    view: {
      id: `${outage.url}|${outage.type}|${dates.join(",")}|${outage.timeFrom ?? ""}|${outage.timeTo ?? ""}|${outage.places.join(",")}`,
      title: look.title,
      place: placeOf(outage.places),
      when,
      time,
      note: noteOf(outage.title, look.title),
      href: storyHref(outage.url, links),
      external: false,
      sourceTitle,
      also: alsoLine(sourceTitle, outage.alsoReported),
      image: imageByUrl.get(outage.url) ?? null,
      icon: look.icon,
      color: look.color,
    },
  };
}

function mapEvent(
  event: DigestAfisha,
  nowKey: string,
  imageByUrl: Map<string, string | null>,
  titleByUrl: Map<string, string>,
  titleBySource: Map<string, string>,
  links: Map<string, string>,
): EventView | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(event.date)) return null;
  const time = validHm(event.time);
  const end = time ? `${event.date}T${time}` : `${addDaysYmd(event.date, 1)}T00:00`;
  if (end <= nowKey) return null;
  const parts = eventParts(event.date);
  if (!parts) return null;
  const sourceTitle = titleByUrl.get(event.url) || titleBySource.get(event.source) || event.source;
  const title = event.title.replace(/\s+/g, " ").trim();
  if (!title) return null;
  return {
    id: `${event.url}|${event.date}|${time ?? ""}|${title}`,
    title,
    day: parts.day,
    month: parts.month,
    weekday: parts.weekday,
    time: prettyTime(time),
    place: event.place?.trim() || null,
    price: formatTicketPrice(event.price),
    age: event.age?.trim() || null,
    href: storyHref(event.url, links),
    external: false,
    sourceTitle,
    also: alsoLine(sourceTitle, event.alsoReported),
    image: imageByUrl.get(event.url) ?? null,
    sort: time ? `${event.date}T${time}` : `${event.date}T00:00`,
  };
}

function dedupeEvents(events: EventView[]): EventView[] {
  const seen = new Map<string, EventView>();
  for (const event of events) {
    const key = `${event.title.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ")}|${event.sort}|${(event.place ?? "").toLowerCase()}`;
    const prev = seen.get(key);
    if (!prev) {
      seen.set(key, event);
      continue;
    }
    if (!prev.also && event.also) seen.set(key, { ...prev, also: event.also });
  }
  return [...seen.values()];
}

export function presentDigest(
  digest: CityDigest,
  now: number,
  origin: Exclude<PageOrigin, "static"> = "live",
): PageBundle {
  const nowKey = moscowStamp(now);
  const stories = [...(digest.catalog ?? []), ...digest.items];
  const links = storyLinks(digest);
  const imageByUrl = new Map(stories.map((item) => [item.url, sourceImage(item.image)]));
  const titleByUrl = new Map(stories.map((item) => [item.url, item.sourceTitle]));
  const titleBySource = new Map(digest.sources.map((source) => [source.id, source.title]));
  const news = digest.items.map(mapNews).sort((a, b) => {
    const at = Date.parse(a.at);
    const bt = Date.parse(b.at);
    const as = Number.isNaN(at) ? 0 : at;
    const bs = Number.isNaN(bt) ? 0 : bt;
    return bs - as || a.id.localeCompare(b.id);
  });
  const ranked = digest.outages
    .map((outage) => mapOutage(outage, nowKey, imageByUrl, titleByUrl, titleBySource, links))
    .filter((row): row is Exclude<typeof row, "drop"> => row !== "drop")
    .sort(
      (a, b) => a.rank - b.rank || a.key.localeCompare(b.key) || a.view.id.localeCompare(b.view.id),
    );
  const seenOutages = new Set<string>();
  const outages: OutageView[] = [];
  for (const row of ranked) {
    if (seenOutages.has(row.view.id)) continue;
    seenOutages.add(row.view.id);
    outages.push(row.view);
  }
  const events = dedupeEvents(
    digest.afisha
      .map((event) => mapEvent(event, nowKey, imageByUrl, titleByUrl, titleBySource, links))
      .filter((event): event is EventView => event !== null)
      .sort((a, b) => a.sort.localeCompare(b.sort) || a.id.localeCompare(b.id)),
  );
  const issue = issueLabel(now);
  return {
    origin,
    updatedAt: digest.updatedAt,
    dropped: digest.dropped,
    banner: bannerOf(origin, digest.dropped),
    ...issue,
    news,
    slots: {
      water: slotHref(digest.slots.water, links),
      power: slotHref(digest.slots.power, links),
      road: slotHref(digest.slots.road, links),
    },
    outages,
    notices: news.filter((item) => item.section === "zhkh"),
    events,
    emptyOutages: EMPTY_OUTAGES,
    emptyEvents: EMPTY_EVENTS,
  };
}

function staticNews(): NewsView[] {
  return [...ARTICLES]
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.slug.localeCompare(b.slug)))
    .map((article) => {
      const style = ARTICLE_STYLE[article.section];
      return {
        id: article.slug,
        title: article.title,
        lead: article.lead,
        text: article.body.join("\n\n"),
        at: `${article.date}T12:00:00+03:00`,
        when: moscowDayLabel(`${article.date}T12:00:00+03:00`),
        section: style.section,
        kicker: article.kicker,
        icon: style.icon,
        color: style.color,
        sourceTitle: "",
        href: `/news/${article.slug}`,
        external: false,
        image: null,
        also: "",
      };
    });
}

export function staticPages(now = Date.now()): PageBundle {
  const news = staticNews();
  const issue = issueLabel(now);
  const water = OUTAGES[0];
  const power = OUTAGES[1];
  return {
    origin: "static",
    updatedAt: null,
    dropped: 0,
    banner: bannerOf("static", 0),
    ...issue,
    news,
    slots: {
      water: {
        state: "yes",
        line: water ? `${water.place}. ${water.when}` : "Свежих сообщений о воде нет",
      },
      power: {
        state: "yes",
        line: power ? `${power.place}. ${power.when}` : "Свежих сообщений о свете нет",
      },
      road: { state: "no", line: "Свежих сообщений о дорогах нет" },
    },
    outages: OUTAGES.map((item, index) => ({
      id: `static-outage-${index}`,
      title: item.title,
      place: item.place,
      when: item.when,
      time: null,
      note: null,
      href: null,
      external: false,
      sourceTitle: "",
      also: "",
      image: null,
      icon: item.title === "Свет" ? "bolt" : "drop",
      color: item.title === "Свет" ? "#9A6B1E" : "#1E3A52",
    })),
    notices: news.filter((item) => item.section === "zhkh"),
    events: EVENTS.map((event, index) => ({
      id: `static-event-${index}`,
      title: event.title,
      day: event.date,
      month: "",
      weekday: null,
      time: null,
      place: event.place,
      price: null,
      age: null,
      href: null,
      external: false,
      sourceTitle: "",
      also: "",
      image: null,
      sort: `static-${index}`,
    })),
    emptyOutages: EMPTY_OUTAGES,
    emptyEvents: EMPTY_EVENTS,
  };
}

export function pagesFromDigest(
  digest: CityDigest | null,
  origin: PageOrigin,
  now: number,
): PageBundle {
  if (!digest || origin === "static") return staticPages(now);
  return presentDigest(digest, now, origin);
}

export function selectDigest<T extends { sources: { ok: boolean }[] }>(
  previous: T | null,
  fetched: T | null,
  failed: boolean,
): { digest: T | null; origin: PageOrigin } {
  const ok = (value: T | null) => Boolean(value && value.sources.some((source) => source.ok));
  if (!failed && ok(fetched)) return { digest: fetched, origin: "live" };
  if (ok(previous)) return { digest: previous, origin: "cache" };
  return { digest: null, origin: "static" };
}
