import type { PaperIcon } from "../../components/paper-mark.tsx";
import {
  shownHeadline,
  withoutRepeatedHeadline,
  type CityDigest,
  type CityItem,
  type CityMember,
  type Kind,
} from "../city-feed.ts";
import { type PassedPost } from "../city-feed.ts";
import { alsoLine, sourceImage } from "../digest-view.ts";
import { cleanLead, normalizeHeadline, polishBody } from "../headlines.ts";
import type { AfishaEvent } from "../extract/events.ts";
import { addDays, findDates, moscowYmd } from "../extract/when.ts";
import type { Outage } from "../extract/outages.ts";
import { applyLlmEdits } from "../llm/merge.ts";
import { emptySnapshot, type LlmSnapshot } from "../llm/results.ts";
import {
  archiveHref,
  hasMark,
  markLoose,
  splitMarks,
  type TextPart,
} from "./query.ts";

export type ArchiveCard = {
  id: string;
  href: string;
  title: string;
  titleParts: TextPart[];
  lead: string;
  leadParts: TextPart[];
  snippetParts: TextPart[];
  text: string;
  kicker: string;
  section: string;
  color: string;
  icon: PaperIcon;
  rubric: string;
  at: string | null;
  when: string;
  sourceTitle: string;
  sourceUrl: string;
  image: string | null;
  also: string;
  /** true — text это полный пересказ, lead можно показать над ним. */
  rewritten: boolean;
  address: string | null;
  venue: string | null;
  price: string | null;
  eventDate: string | null;
  eventTime: string | null;
  firstSeen: string;
  lastSeen: string;
};

export type ArchiveInput = {
  id: string;
  source: string;
  sourceTitle: string;
  url: string;
  title: string;
  lead: string;
  body: string;
  rewrittenTitle: string | null;
  rewrittenLead: string | null;
  rewrittenBody: string | null;
  rubric: string;
  publishedAt: string | null;
  eventDate: string | null;
  eventTime: string | null;
  venue: string | null;
  price: string | null;
  address: string | null;
  imageUrl: string | null;
  clusterId: string;
  dedupStage: string;
  dedupScore: number;
  dedupBorderline: boolean;
  alsoReported: CityItem["alsoReported"];
  outages: Outage[];
  afisha: AfishaEvent[];
  members: CityMember[];
  fingerprint: string;
  firstSeen: string;
  lastSeen: string;
};

const LOOK: Record<string, { kicker: string; section: string; color: string; icon: PaperIcon }> = {
  water: { kicker: "ЖКХ", section: "zhkh", color: "#1E3A52", icon: "drop" },
  power: { kicker: "ЖКХ", section: "zhkh", color: "#9A6B1E", icon: "bolt" },
  road: { kicker: "Дороги", section: "transport", color: "#B8432F", icon: "road" },
  transport: { kicker: "Транспорт", section: "transport", color: "#1E3A52", icon: "bus" },
  afisha: { kicker: "Афиша", section: "afisha", color: "#1A2330", icon: "cal" },
  news: { kicker: "Новости", section: "news", color: "#1E3A52", icon: "news" },
};

const QUIET = { state: "unknown" as const, line: "" };

export function asKind(value: string): Kind {
  if (
    value === "water" ||
    value === "power" ||
    value === "road" ||
    value === "transport" ||
    value === "afisha" ||
    value === "news"
  ) {
    return value;
  }
  return "news";
}

function clean(value: string | null | undefined): string | null {
  const text = value?.replace(/\s+/g, " ").trim();
  return text ? text : null;
}

function isoOrNull(value: string | null | undefined): string | null {
  if (!value) return null;
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) return null;
  return new Date(ms).toISOString();
}

function dayLabel(iso: string | null): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Europe/Moscow",
    day: "numeric",
    month: "long",
  }).format(new Date(ms));
}

/** Самая поздняя дата в тексте поста. Только регулярки, без модели. */
function sundayOfWeek(postedAt: string): string | null {
  const post = moscowYmd(postedAt);
  if (!post) return null;
  const delta = post.weekday === 0 ? 0 : 7 - post.weekday;
  return addDays(post, delta);
}

function relativeAfishaDate(text: string, postedAt: string): string | null {
  const post = moscowYmd(postedAt);
  if (!post) return null;
  const dates: string[] = [];
  if (/(?<![\p{L}\p{N}])послезавтра(?![\p{L}\p{N}])/iu.test(text)) dates.push(addDays(post, 2));
  else if (/(?<![\p{L}\p{N}])завтра(?![\p{L}\p{N}])/iu.test(text)) dates.push(addDays(post, 1));
  if (/(?<![\p{L}\p{N}])сегодня(?![\p{L}\p{N}])/iu.test(text)) dates.push(addDays(post, 0));
  if (/на\s+этой\s+неделе|до\s+конца\s+недели|в\s+эти\s+выходные|в\s+выходные|на\s+выходных/iu.test(text)) {
    const sunday = sundayOfWeek(postedAt);
    if (sunday) dates.push(sunday);
  }
  return dates.sort().at(-1) ?? null;
}

/** Самая поздняя дата в тексте поста. Явная дата важнее «завтра» и «на этой неделе». */
export function latestAfishaDate(text: string, postedAt: string | null | undefined): string | null {
  if (!postedAt || Number.isNaN(Date.parse(postedAt))) return null;
  const dates = findDates(text, postedAt, { skipMeta: true, relative: false })
    .map((hit) => hit.date)
    .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date))
    .sort();
  return dates.at(-1) ?? relativeAfishaDate(text, postedAt);
}

function structured(
  outages: Outage[],
  afisha: AfishaEvent[],
  fallback?: { text: string; postedAt: string | null },
) {
  const places = [
    ...new Set(outages.flatMap((outage) => outage.places.map((place) => place.trim()).filter(Boolean))),
  ];
  const afishaDates = afisha
    .map((event) => event.date)
    .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date))
    .sort();
  const outageDates = outages
    .flatMap((outage) => outage.dates)
    .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date))
    .sort();
  let eventDate = (fallback ? afishaDates : [...outageDates, ...afishaDates].sort()).at(-1) ?? null;
  if (!afishaDates.length && fallback) {
    eventDate = latestAfishaDate(fallback.text, fallback.postedAt);
  }
  const event = afisha.find((item) => item.place || item.price || item.time) ?? afisha[0];
  const timed = outages.find((outage) => outage.timeFrom || outage.timeTo);
  const range = timed ? [timed.timeFrom, timed.timeTo].filter(Boolean).join("–") : "";
  return {
    eventDate,
    eventTime: clean(event?.time) ?? (range || null),
    venue: clean(event?.place),
    price: clean(event?.price),
    address: places.length ? places.join(", ") : null,
  };
}

function stubDigest(items: CityItem[]): CityDigest {
  return {
    updatedAt: new Date().toISOString(),
    dropped: 0,
    sources: [],
    items,
    slots: { water: QUIET, power: QUIET, road: QUIET },
    events: [],
    outages: [],
    afisha: [],
    dedupStats: {
      before: items.length,
      after: items.length,
      clusters: 0,
      borderline: 0,
      stages: { exact: 0, fact: 0, fuzzy: 0 },
      outagesBefore: 0,
      outagesAfter: 0,
      afishaBefore: 0,
      afishaAfter: 0,
      examples: [],
      borderlineExamples: [],
    },
  };
}

export function rowsFromPosts(
  posts: PassedPost[],
  now: number,
  snapshot: LlmSnapshot = emptySnapshot(),
): ArchiveInput[] {
  const originals = posts.map((post) => post.item).filter((item) => item.id && item.url);
  if (!originals.length) return [];
  let edited = originals;
  try {
    edited = applyLlmEdits(stubDigest(originals), snapshot, now).items;
  } catch {
    edited = originals;
  }
  const byId = new Map(edited.map((item) => [item.id, item]));
  const seenAt = new Date(now).toISOString();
  const rows: ArchiveInput[] = [];
  for (const post of posts) {
    const item = post.item;
    if (!item.id || !item.url) continue;
    const next = byId.get(item.id);
    const rubric = next?.kind ?? item.kind;
    const facts = structured(
      post.outages,
      post.afisha,
      rubric === "afisha"
        ? { text: [item.title, item.lead, item.text].filter(Boolean).join("\n"), postedAt: item.at }
        : undefined,
    );
    rows.push({
      id: item.id,
      source: item.source,
      sourceTitle: item.sourceTitle,
      url: item.url,
      title: item.title || "Сообщение",
      lead: item.lead || "",
      body: item.text,
      rewrittenTitle: next && next.title !== item.title ? next.title : null,
      rewrittenLead: next && next.lead !== item.lead ? next.lead : null,
      rewrittenBody: next?.rewrite?.trim() || null,
      rubric,
      publishedAt: isoOrNull(item.at),
      eventDate: facts.eventDate,
      eventTime: facts.eventTime,
      venue: facts.venue,
      price: facts.price,
      address: facts.address,
      imageUrl: sourceImage(item.image),
      clusterId: item.dedup.clusterId,
      dedupStage: item.dedup.stage,
      dedupScore: Number.isFinite(item.dedup.score) ? item.dedup.score : 0,
      dedupBorderline: Boolean(item.dedup.borderline),
      alsoReported: item.alsoReported ?? [],
      outages: post.outages,
      afisha: post.afisha,
      members: item.members ?? [],
      fingerprint: item.fingerprint,
      firstSeen: seenAt,
      lastSeen: seenAt,
    });
  }
  return rows;
}

export type StoredArchiveRow = {
  id: string;
  source: string;
  source_title: string;
  url: string;
  title: string;
  lead: string;
  body: string;
  rewritten_title: string | null;
  rewritten_lead: string | null;
  rewritten_body: string | null;
  rubric: string;
  published_at: Date | string | null;
  event_date: string | null;
  event_time: string | null;
  venue: string | null;
  price: string | null;
  address: string | null;
  image_url: string | null;
  image_clean?: string | null;
  image_show?: string | null;
  image_clean_state?: string | null;
  cluster_id: string | null;
  dedup_stage: string | null;
  dedup_score: number | string | null;
  dedup_borderline: boolean;
  also_reported: unknown;
  outages: unknown;
  afisha: unknown;
  members: unknown;
  fingerprint: string;
  first_seen: Date | string;
  last_seen: Date | string;
  title_hl?: string | null;
  lead_hl?: string | null;
  body_hl?: string | null;
};

function asArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function stamp(value: Date | string | null | undefined): string | null {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string" && value) {
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? value : new Date(ms).toISOString();
  }
  return null;
}

export function rowToCityItem(row: StoredArchiveRow): CityItem {
  const members = asArray<CityMember>(row.members);
  const item: CityItem = {
    id: row.id,
    at: stamp(row.published_at) ?? new Date(0).toISOString(),
    text: row.body,
    url: row.url,
    source: row.source,
    sourceTitle: row.source_title,
    image: row.image_url,
    forwardedFrom: null,
    kind: asKind(row.rubric),
    title: row.title,
    lead: row.lead || "",
    fingerprint: row.fingerprint || "",
    alsoReported: asArray<CityItem["alsoReported"][number]>(row.also_reported),
    dedup: {
      clusterId: row.cluster_id || row.id,
      stage: (row.dedup_stage as CityItem["dedup"]["stage"]) || "none",
      score: Number(row.dedup_score ?? 1) || 1,
      borderline: Boolean(row.dedup_borderline),
    },
  };
  if (members.length) item.members = members;
  return item;
}

export function rowFromCityItem(item: CityItem): StoredArchiveRow {
  return {
    id: item.id,
    source: item.source,
    source_title: item.sourceTitle,
    url: item.url,
    title: item.title,
    lead: item.lead,
    body: item.text,
    rewritten_title: null,
    rewritten_lead: null,
    rewritten_body: item.rewrite?.trim() || null,
    rubric: item.kind,
    published_at: item.at,
    event_date: null,
    event_time: null,
    venue: null,
    price: null,
    address: null,
    image_url: item.image ?? null,
    cluster_id: item.dedup.clusterId,
    dedup_stage: item.dedup.stage,
    dedup_score: item.dedup.score,
    dedup_borderline: item.dedup.borderline,
    also_reported: item.alsoReported,
    outages: [],
    afisha: [],
    members: item.members ?? [],
    fingerprint: item.fingerprint,
    first_seen: item.at,
    last_seen: item.at,
  };
}

export type HighlightMode = "fts" | "trigram" | "none";

function photoOf(row: StoredArchiveRow | undefined): string | null {
  if (!row) return null;
  if (row.image_show === "original") return row.image_url;
  if ((row.image_clean_state === "ok" || row.image_clean_state === "pending") && row.image_clean) return row.image_clean;
  return row.image_url;
}

export function cardsFromRows(
  rows: StoredArchiveRow[],
  snapshot: LlmSnapshot,
  now: number,
  mode: HighlightMode = "none",
  query = "",
): ArchiveCard[] {
  if (!rows.length) return [];
  const originals = rows.map(rowToCityItem);
  let edited: CityItem[] = originals;
  try {
    edited = applyLlmEdits(stubDigest(originals), snapshot, now).items;
  } catch {
    edited = originals;
  }
  const rowById = new Map(rows.map((row) => [row.id, row]));
  const cards: ArchiveCard[] = [];
  for (const item of edited) {
    const row = rowById.get(item.id) ?? rows.find((candidate) => candidate.url === item.url);
    const look = LOOK[item.kind] ?? LOOK[row?.rubric ?? ""] ?? LOOK.news;
    const at = stamp(row?.published_at) ?? isoOrNull(item.at);
    const stored = snapshot.items[item.id];
    const fromColumn =
      !stored && row?.rewritten_body?.trim() ? row.rewritten_body.trim() : "";
    const rewrite = item.rewrite?.trim() || fromColumn;
    const rewritten = Boolean(rewrite);
    const title = normalizeHeadline(rewritten ? item.title : shownHeadline(item.title, item.text || row?.body || ""));
    const titleParts = highlightField(row?.title_hl, title, query, mode);
    const leadSource = cleanLead(item.lead || row?.lead || "");
    const leadParts = highlightField(row?.lead_hl, leadSource, query, mode);
    const snippetParts =
      mode === "fts" && row?.body_hl
        ? splitMarks(row.body_hl).filter((part) => part.text)
        : mode === "trigram"
          ? markLoose(row?.body || item.text, query)
          : [];
    cards.push({
      id: item.id,
      href: archiveHref(item.id, title),
      title,
      titleParts: hasMark(titleParts) ? titleParts : [{ text: title, mark: false }],
      lead: leadSource,
      leadParts: hasMark(leadParts) ? leadParts : [{ text: leadSource, mark: false }],
      snippetParts: hasMark(snippetParts) ? snippetParts : [],
      text: polishBody(rewritten ? rewrite : withoutRepeatedHeadline(title, item.text), leadSource),
      rewritten,
      kicker: look.kicker,
      section: look.section,
      color: look.color,
      icon: look.icon,
      rubric: item.kind,
      at,
      when: dayLabel(at),
      sourceTitle: item.sourceTitle,
      sourceUrl: item.url,
      image: sourceImage(photoOf(row) ?? item.image),
      also: alsoLine(item.sourceTitle, item.alsoReported),
      address: row?.address ?? null,
      venue: row?.venue ?? null,
      price: row?.price ?? null,
      eventDate: row?.event_date ?? null,
      eventTime: row?.event_time ?? null,
      firstSeen: stamp(row?.first_seen) ?? "",
      lastSeen: stamp(row?.last_seen) ?? "",
    });
  }
  return cards;
}

function highlightField(
  headline: string | null | undefined,
  plain: string,
  query: string,
  mode: HighlightMode,
): TextPart[] {
  if (mode === "fts" && headline) return splitMarks(headline);
  if (mode === "trigram") return markLoose(plain, query);
  return [{ text: plain, mark: false }];
}
