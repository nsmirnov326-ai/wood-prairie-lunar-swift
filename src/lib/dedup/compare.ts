import type { AfishaEvent } from "../extract/events.ts";
import type { Outage } from "../extract/outages.ts";
import { venuePlaces } from "../extract/places.ts";
import { classify } from "../geo/match.ts";
import { DEDUP, FORWARD_MARK, FORWARD_PENALTY, SOURCE_TIER } from "./config.ts";
import type { Link } from "./cluster.ts";
import {
  containment,
  contentTokens,
  cosine,
  extractEntities,
  extractNumbers,
  jaccard,
  minutesOf,
  sharedTokenCount,
  textKey,
  wordCount,
  wordShingles,
} from "./text.ts";
import type { DedupPost } from "./types.ts";
import { canonicalUrl } from "./url.ts";

export type Addr = { street: string; houses: Set<string>; whole: boolean };

export type EventFeat = {
  event: AfishaEvent;
  placeKey: string | null;
  titleTokens: string[];
};

export type Features = {
  id: string;
  urlKey: string;
  textKey: string;
  shingles: Set<string>;
  words: number;
  tokens: string[];
  entities: Set<string>;
  numbers: Set<string>;
  forwardUrl: string | null;
  forwarded: boolean;
  events: EventFeat[];
  outages: { outage: Outage; addrs: Addr[] }[];
  publishedAt: string;
};

export function buildFeatures(post: DedupPost): Features {
  const forwardUrl = canonicalUrl(post.forwardedFrom?.url);
  return {
    id: post.id,
    urlKey: canonicalUrl(post.url),
    textKey: textKey(post.text),
    shingles: wordShingles(post.text),
    words: wordCount(post.text),
    tokens: contentTokens(post.text),
    entities: extractEntities(post.text),
    numbers: extractNumbers(post.text),
    forwardUrl: forwardUrl || null,
    forwarded: isForward(post),
    events: post.afisha.map((event) => ({
      event,
      placeKey: placeKey(event.place),
      titleTokens: contentTokens(event.title),
    })),
    outages: post.outages.map((outage) => ({ outage, addrs: parseAddrs(outage.places) })),
    publishedAt: post.at,
  };
}

export function isForward(post: DedupPost): boolean {
  if (post.forwardedFrom?.name || post.forwardedFrom?.url) return true;
  return FORWARD_MARK.test(post.text.slice(0, 400));
}

export function tierOf(post: DedupPost): number {
  const base = SOURCE_TIER[post.source] ?? 0;
  return isForward(post) ? base - FORWARD_PENALTY : base;
}

export function completeness(post: DedupPost): number {
  let score = Math.min(4, post.text.length / 280);
  if (isHttp(post.image)) score += 4;
  for (const event of post.afisha) {
    if (event.date) score += 1;
    if (event.time) score += 2;
    if (event.place) score += 2;
    if (event.price) score += 2;
    if (event.age) score += 1;
  }
  for (const outage of post.outages) {
    if (outage.dates.length) score += 1;
    if (outage.places.length) score += 2;
    if (outage.timeFrom) score += 1;
    if (outage.timeTo) score += 1;
  }
  return score;
}

export function exactLink(a: Features, b: Features): Link | null {
  if (a.id && a.id === b.id) return { score: 1, borderline: false };
  if (a.urlKey && a.urlKey === b.urlKey) return { score: 1, borderline: false };
  if (a.textKey && a.textKey === b.textKey) return { score: 1, borderline: false };
  if (a.forwardUrl && b.urlKey && a.forwardUrl === b.urlKey) return { score: 1, borderline: false };
  if (b.forwardUrl && a.urlKey && b.forwardUrl === a.urlKey) return { score: 1, borderline: false };
  const overlap = jaccard(a.shingles, b.shingles);
  if (overlap >= DEDUP.exactJaccard) return { score: round(overlap), borderline: false };
  const covered = containment(a.shingles, b.shingles);
  const ratio = lengthRatio(a.words, b.words);
  const enough = Math.min(a.shingles.size, b.shingles.size) >= DEDUP.exactMinShingles;
  if (covered >= DEDUP.exactContainment && ratio >= DEDUP.exactLengthRatio && enough) {
    return { score: round(covered), borderline: false };
  }
  if (
    (a.forwarded || b.forwarded) &&
    (overlap >= DEDUP.forwardJaccard || covered >= DEDUP.forwardJaccard)
  ) {
    return { score: round(Math.max(overlap, covered)), borderline: false };
  }
  return null;
}

export function factLink(a: Features, b: Features): Link | null {
  let best = 0;
  for (const left of a.events) {
    for (const right of b.events) {
      const score = eventScore(left, right);
      if (score > best) best = score;
    }
  }
  for (const left of a.outages) {
    for (const right of b.outages) {
      const score = outageScore(left.outage, left.addrs, right.outage, right.addrs);
      if (score > best) best = score;
    }
  }
  if (!best) return null;
  if (!factsAlign(a, b)) return null;
  return { score: round(best), borderline: false };
}

/**
 * Набор фактов меньшего поста покрывается большим.
 * Одна улица из общей сводки склеивается со сводкой, две разные улицы — нет.
 * Разные даты одного спектакля сюда не попадают: eventScore требует одну дату.
 */
export function factsAlign(a: Features, b: Features): boolean {
  if (a.events.length && b.events.length) {
    // Разные даты одного спектакля — разные события, даже если зал и название те же.
    if (!sameDates(a.events, b.events)) return false;
    const paired = a.events.some((event) => b.events.some((other) => eventScore(event, other) > 0));
    if (!paired) return false;
  }
  if (a.outages.length && b.outages.length) {
    const small = a.outages.length <= b.outages.length ? a.outages : b.outages;
    const large = small === a.outages ? b.outages : a.outages;
    const covered = small.every((outage) =>
      large.some(
        (other) => outageScore(outage.outage, outage.addrs, other.outage, other.addrs) > 0,
      ),
    );
    if (!covered) return false;
  }
  const eventHit =
    a.events.length > 0 &&
    b.events.length > 0 &&
    a.events.some((event) => b.events.some((other) => eventScore(event, other) > 0));
  const outageHit =
    a.outages.length > 0 &&
    b.outages.length > 0 &&
    a.outages.some((outage) =>
      b.outages.some(
        (other) => outageScore(outage.outage, outage.addrs, other.outage, other.addrs) > 0,
      ),
    );
  return eventHit || outageHit;
}

function sameDates(a: EventFeat[], b: EventFeat[]): boolean {
  const left = new Set(a.map((item) => item.event.date).filter(Boolean));
  const right = new Set(b.map((item) => item.event.date).filter(Boolean));
  if (!left.size || left.size !== right.size) return false;
  for (const date of left) if (!right.has(date)) return false;
  return true;
}

/** Оба поста уже разобраны в факты, и эти факты не про одно и то же — нечёткий этап их не клеит. */
export function structuredConflict(a: Features, b: Features): boolean {
  const left = a.events.length + a.outages.length;
  const right = b.events.length + b.outages.length;
  if (!left || !right) return false;
  return !factsAlign(a, b);
}

function sameEventSlot(a: Features, b: Features): boolean {
  return a.events.some((event) =>
    b.events.some(
      (other) =>
        event.event.date &&
        event.event.date === other.event.date &&
        timesCompatible(event.event.time, other.event.time) &&
        placesCompatible(event.placeKey, other.placeKey) &&
        Boolean(event.placeKey && other.placeKey),
    ),
  );
}

export function fuzzyLink(
  a: Features,
  b: Features,
  idf: Map<string, number>,
  windowMs: number,
): Link | null {
  if (!within(a, b, windowMs)) return null;
  if (!sameEventSlot(a, b) && structuredConflict(a, b)) return null;
  if (a.tokens.length < 4 || b.tokens.length < 4) return null;
  if (sharedTokenCount(a.tokens, b.tokens) < DEDUP.fuzzyMinShared) return null;
  const score = fuzzyScore(a, b, idf);
  if (score >= DEDUP.fuzzyHigh) return { score: round(score), borderline: false };
  if (score >= DEDUP.fuzzyLow) return { score: round(score), borderline: true };
  return null;
}

export function fuzzyScore(a: Features, b: Features, idf: Map<string, number>): number {
  const text = cosine(a.tokens, b.tokens, idf);
  const entities = jaccard(a.entities, b.entities);
  const numbers = jaccard(a.numbers, b.numbers);
  const raw =
    text * DEDUP.weightCosine + entities * DEDUP.weightEntity + numbers * DEDUP.weightNumber;
  return Math.max(0, Math.min(1, raw));
}

export function withinPublished(leftAt: string, rightAt: string, windowMs: number): boolean {
  const left = Date.parse(leftAt);
  const right = Date.parse(rightAt);
  if (Number.isNaN(left) || Number.isNaN(right)) return false;
  return Math.abs(left - right) <= windowMs;
}

function within(a: Features, b: Features, windowMs: number): boolean {
  return withinPublished(a.publishedAt, b.publishedAt, windowMs);
}

export function mergeEvents(canonical: AfishaEvent[], extras: AfishaEvent[]): AfishaEvent[] {
  const events = canonical.map((event) => ({ ...event }));
  const feats = events.map((event) => ({
    event,
    placeKey: placeKey(event.place),
    titleTokens: contentTokens(event.title),
  }));
  for (const extra of extras) {
    const feat = {
      event: extra,
      placeKey: placeKey(extra.place),
      titleTokens: contentTokens(extra.title),
    };
    const host = feats.find((item) => eventScore(item, feat) > 0);
    if (!host) continue;
    if (!host.event.time && extra.time) host.event.time = extra.time;
    if (!host.event.place && extra.place) host.event.place = extra.place;
    if (!host.event.price && extra.price) host.event.price = extra.price;
    if (!host.event.age && extra.age) host.event.age = extra.age;
  }
  return events;
}

export function mergeOutageList(canonical: Outage[], extras: Outage[]): Outage[] {
  const list = canonical.map((outage) => ({
    ...outage,
    dates: [...outage.dates],
    places: [...outage.places],
  }));
  for (const extra of extras) {
    const extraAddrs = parseAddrs(extra.places);
    const host = list.find(
      (outage) => outageScore(outage, parseAddrs(outage.places), extra, extraAddrs) > 0,
    );
    if (!host) continue;
    if (!host.timeFrom && extra.timeFrom) host.timeFrom = extra.timeFrom;
    if (!host.timeTo && extra.timeTo) host.timeTo = extra.timeTo;
    if (!host.places.length && extra.places.length) host.places = [...extra.places];
    else host.places = preferSpecific(host.places, extra.places);
  }
  return list;
}

export function isHttp(url: string | null | undefined): url is string {
  return !!url && /^https?:\/\//i.test(url);
}

function eventScore(a: EventFeat, b: EventFeat): number {
  if (!a.event.date || !b.event.date || a.event.date !== b.event.date) return 0;
  if (!timesCompatible(a.event.time, b.event.time)) return 0;
  if (!placesCompatible(a.placeKey, b.placeKey)) return 0;
  const shared = a.titleTokens.filter((token) => b.titleTokens.includes(token)).length;
  const samePrice = Boolean(a.event.price && b.event.price && a.event.price === b.event.price);
  if (!titlesSimilar(a.titleTokens, b.titleTokens) && shared < 1 && !samePrice) return 0;
  const title = jaccard(new Set(a.titleTokens), new Set(b.titleTokens));
  return 0.82 + 0.18 * title;
}

function titlesSimilar(a: string[], b: string[]): boolean {
  if (!a.length || !b.length) return false;
  const left = new Set(a);
  const right = new Set(b);
  let shared = 0;
  for (const token of left) if (right.has(token)) shared += 1;
  if (!shared) return false;
  const union = left.size + right.size - shared;
  const jac = shared / union;
  if (jac >= DEDUP.titleJaccard) return true;
  const cover = shared / Math.min(left.size, right.size);
  return cover >= DEDUP.titleCover;
}

function timesCompatible(a: string | null, b: string | null): boolean {
  if (!a || !b) return true;
  return Math.abs(minutesOf(a) - minutesOf(b)) <= DEDUP.eventTimeWindowMin;
}

function placesCompatible(a: string | null, b: string | null): boolean {
  if (a && b) {
    if (a === b) return true;
    if (a.startsWith("t:") && b.startsWith("t:")) {
      const left = a.slice(2);
      const right = b.slice(2);
      return left.includes(right) || right.includes(left);
    }
    return false;
  }
  return true;
}

function outageScore(a: Outage, aAddrs: Addr[], b: Outage, bAddrs: Addr[]): number {
  if (a.type !== b.type) return 0;
  if (!shareDate(a.dates, b.dates)) return 0;
  if (!aAddrs.length || !bAddrs.length) return 0;
  if (!addressesOverlap(aAddrs, bAddrs)) return 0;
  if (!outageTimesCompatible(a, b)) return 0;
  const houses = aAddrs.some((addr) => addr.houses.size) && bAddrs.some((addr) => addr.houses.size);
  return houses ? 0.94 : 0.86;
}

function shareDate(a: string[], b: string[]): boolean {
  if (!a.length || !b.length) return false;
  const right = new Set(b);
  return a.some((date) => right.has(date));
}

function outageTimesCompatible(a: Outage, b: Outage): boolean {
  if (!a.timeFrom || !b.timeFrom) return true;
  if (rangesOverlap(a.timeFrom, a.timeTo, b.timeFrom, b.timeTo)) return true;
  return Math.abs(minutesOf(a.timeFrom) - minutesOf(b.timeFrom)) < DEDUP.outageGapMin;
}

function rangesOverlap(
  aFrom: string,
  aTo: string | null,
  bFrom: string,
  bTo: string | null,
): boolean {
  const span = (from: string, to: string | null) => {
    const start = minutesOf(from);
    let end = to ? minutesOf(to) : start + 90;
    if (end <= start) end += 24 * 60;
    return [start, end] as const;
  };
  const [aStart, aEnd] = span(aFrom, aTo);
  const [bStart, bEnd] = span(bFrom, bTo);
  return aStart < bEnd && bStart < aEnd;
}

function addressesOverlap(a: Addr[], b: Addr[]): boolean {
  for (const left of a) {
    for (const right of b) {
      if (!left.street || left.street !== right.street) continue;
      if (left.whole || right.whole) return true;
      if (!left.houses.size || !right.houses.size) return true;
      for (const house of left.houses) if (right.houses.has(house)) return true;
    }
  }
  return false;
}

function parseAddrs(places: string[]): Addr[] {
  const out: Addr[] = [];
  for (const place of places) {
    const whole = /вся улица/i.test(place);
    const houses = new Set<string>();
    const list = place.match(/д\.?\s*([0-9].*)$/i)?.[1] ?? "";
    for (const part of list.split(/[,;]/)) {
      const house = part
        .trim()
        .toLowerCase()
        .replace(/ё/g, "е")
        .match(/^\d{1,3}[a-zа-я]?/);
      if (house?.[0]) houses.add(house[0]);
    }
    const geo = classify(place, { assume_local_source: false });
    const street = geo.matches.find(
      (hit) => hit.category === "streets" || hit.category === "districts",
    );
    const key =
      street?.entity ??
      place.toLowerCase().replace(/ё/g, "е").replace(/,.*/, "").replace(/\s+/g, " ").trim();
    if (!key) continue;
    out.push({ street: key, houses, whole });
  }
  return out;
}

function placeKey(place: string | null): string | null {
  if (!place) return null;
  const venues = venuePlaces(place);
  if (venues[0]) return `v:${venues[0].entity}`;
  const geo = classify(place, { assume_local_source: false });
  const hit = geo.matches.find(
    (item) =>
      item.category === "objects" || item.category === "streets" || item.category === "districts",
  );
  if (hit && hit.category !== "town_names") return `${hit.category}:${hit.entity}`;
  const text = place
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^a-zа-я0-9]+/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text ? `t:${text}` : null;
}

function preferSpecific(current: string[], extra: string[]): string[] {
  if (!extra.length) return current;
  const next = [...current];
  for (const place of extra) {
    const addr = parseAddrs([place])[0];
    if (!addr) continue;
    const index = next.findIndex((item) => parseAddrs([item])[0]?.street === addr.street);
    if (index < 0) continue;
    const host = parseAddrs([next[index] ?? ""])[0];
    if (host && !host.houses.size && addr.houses.size) next[index] = place;
  }
  return next;
}

function lengthRatio(a: number, b: number): number {
  if (!a || !b) return 0;
  return Math.min(a, b) / Math.max(a, b);
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
