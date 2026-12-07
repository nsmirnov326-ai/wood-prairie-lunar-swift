import { clusterIndexes } from "./cluster.ts";
import {
  buildFeatures,
  completeness,
  exactLink,
  factLink,
  fuzzyLink,
  isHttp,
  mergeEvents,
  mergeOutageList,
  tierOf,
  type Features,
} from "./compare.ts";
import { DEDUP } from "./config.ts";
import { hashText, idfOf } from "./text.ts";
import type {
  AlsoReported,
  DedupExample,
  DedupInfo,
  DedupPost,
  DedupStage,
  DedupStats,
  DedupeOptions,
  SeenRecord,
} from "./types.ts";
import { canonicalUrl } from "./url.ts";

export { canonicalUrl } from "./url.ts";
export { normalizeText, textKey } from "./text.ts";
export type {
  AlsoReported,
  DedupExample,
  DedupInfo,
  DedupPost,
  DedupStage,
  DedupStats,
  DedupeOptions,
  SeenRecord,
  SeenStore,
} from "./types.ts";

type Hist = {
  record: SeenRecord;
  stage: Exclude<DedupStage, "none">;
  score: number;
  borderline: boolean;
};

type Item = DedupPost & {
  features: Features;
  alsoReported: AlsoReported[];
  dedup: DedupInfo;
  history: Hist[];
  originals: Item[];
};

export type PublishedItem = DedupPost & {
  alsoReported: AlsoReported[];
  dedup: DedupInfo;
  /** Тексты участников только у пограничного кластера: модели есть из чего решить, один это сюжет или нет. */
  members?: DedupPost[];
};

export type DedupeResult = {
  items: PublishedItem[];
  dropped: number;
  stats: DedupStats;
};

/**
 * Дедупликация после геокодера и экстракторов.
 * 1. Точное совпадение: канонический URL, хеш текста, шинглы, маркер пересылки.
 * 2. Факты: афиша (дата + время + площадка + заголовок) и отключения (дата + адреса + тип).
 * 3. Нечёткий этап новостей: TF-IDF по стемам, бонус за общие сущности и числа.
 * Кластеры собираются union-find и режутся, если участник не похож на прототип и не на большинство.
 */
export function dedupePrepared(posts: DedupPost[], options: DedupeOptions = {}): DedupeResult {
  const now = options.now ?? Date.now();
  const enabled = new Set(options.stages ?? ["exact", "fact", "fuzzy"]);
  const outagesBefore = posts.reduce((sum, post) => sum + post.outages.length, 0);
  const afishaBefore = posts.reduce((sum, post) => sum + post.afisha.length, 0);
  let items = posts.map((post) => leaf(post));
  const idf = idfOf(items.map((item) => item.features.tokens));
  const seen = (options.seen?.load() ?? []).filter(
    (record) => now - record.seenAt <= DEDUP.seenTtlMs,
  );
  if (options.seen) attachHistory(items, seen, idf);

  if (enabled.has("exact"))
    items = applyStage(
      items,
      "exact",
      (a, b) => exactLink(a.features, b.features),
      now,
      options.freshWithinMs,
    );
  if (enabled.has("fact"))
    items = applyStage(
      items,
      "fact",
      (a, b) => factLink(a.features, b.features),
      now,
      options.freshWithinMs,
    );
  if (enabled.has("fuzzy")) {
    items = applyStage(
      items,
      "fuzzy",
      (a, b) => fuzzyLink(a.features, b.features, idf, DEDUP.fuzzyWindowMs),
      now,
      options.freshWithinMs,
    );
  }
  if (options.seen) items = glueHistory(items, now, options.freshWithinMs);
  items = items.map((item) => finishHistory(item));
  items.sort((a, b) => timeOf(b) - timeOf(a));

  if (options.seen) options.seen.save(remember(items, seen, now));

  const stats = summarize(posts.length, items, outagesBefore, afishaBefore);
  return {
    items: items.map(publish),
    dropped: posts.length - items.length,
    stats,
  };
}

function leaf(post: DedupPost): Item {
  const features = buildFeatures(post);
  return {
    ...post,
    image: isHttp(post.image) ? post.image : null,
    features,
    alsoReported: [],
    dedup: {
      clusterId: `none-${hashText(features.urlKey || post.id || post.text)}`,
      stage: "none",
      score: 1,
      borderline: false,
    },
    history: [],
    originals: [],
  };
}

function applyStage(
  items: Item[],
  stage: Exclude<DedupStage, "none">,
  relate: (left: Item, right: Item) => { score: number; borderline: boolean } | null,
  now: number,
  freshWithinMs: number | undefined,
): Item[] {
  if (items.length < 2) return items;
  const { groups, scoreOf } = clusterIndexes(items, relate, (indexes) =>
    prototypeIndex(items, indexes),
  );
  return groups.map((indexes) => {
    if (indexes.length === 1) return items[indexes[0] as number] as Item;
    const members = indexes.map((index) => items[index] as Item);
    const judged = scoreOf(indexes);
    return collapse(members, stage, judged.score, judged.borderline, now, freshWithinMs);
  });
}

function collapse(
  members: Item[],
  stage: Exclude<DedupStage, "none">,
  score: number,
  borderline: boolean,
  now: number,
  freshWithinMs: number | undefined,
): Item {
  const canon = pickCanonical(members, now, freshWithinMs);
  const originals = members.flatMap(leaves);
  const canonUrls = new Set(leaves(canon).map((item) => item.features.urlKey));
  const image = isHttp(canon.image) ? canon.image : imageFrom(originals);
  const afisha = mergeEvents(
    canon.afisha,
    originals.filter((item) => !canonUrls.has(item.features.urlKey)).flatMap((item) => item.afisha),
  );
  const outages = mergeOutageList(
    canon.outages,
    originals
      .filter((item) => !canonUrls.has(item.features.urlKey))
      .flatMap((item) => item.outages),
  );
  return {
    ...canon,
    image,
    afisha,
    outages,
    features: canon.features,
    alsoReported: reportedFrom(originals, canon.features.urlKey),
    dedup: {
      clusterId: `${stage}-${hashText(
        originals
          .map((item) => item.features.urlKey || item.id)
          .sort()
          .join("|"),
      )}`,
      stage,
      score: round(score),
      borderline: stage === "fuzzy" && borderline,
    },
    history: members.flatMap((member) => member.history),
    originals,
  };
}

function pickCanonical(members: Item[], now: number, freshWithinMs: number | undefined): Item {
  let pool = members;
  if (freshWithinMs) {
    const fresh = members.filter((item) => {
      const at = timeOf(item);
      return at === Number.POSITIVE_INFINITY || now - at < freshWithinMs;
    });
    if (fresh.length) pool = fresh;
  }
  return pool.slice().sort(compareCanonical)[0] as Item;
}

function compareCanonical(a: Item, b: Item): number {
  const tier = tierOf(b) - tierOf(a);
  if (tier) return tier;
  const rich = completeness(b) - completeness(a);
  if (rich) return rich;
  return timeOf(a) - timeOf(b);
}

function prototypeIndex(items: Item[], indexes: number[]): number {
  let best = indexes[0] as number;
  for (const index of indexes) {
    const tier = tierOf(items[index] as Item) - tierOf(items[best] as Item);
    if (tier > 0 || (tier === 0 && timeOf(items[index] as Item) < timeOf(items[best] as Item)))
      best = index;
  }
  return best;
}

function leaves(item: Item): Item[] {
  return item.originals.length ? item.originals : [item];
}

function reportedFrom(originals: Item[], canonicalKey: string): AlsoReported[] {
  const seen = new Set<string>();
  const out: AlsoReported[] = [];
  for (const item of originals) {
    const key = item.features.urlKey || item.url;
    if (!key || key === canonicalKey || seen.has(key)) continue;
    seen.add(key);
    out.push({
      source: item.sourceTitle || item.source,
      url: item.url,
      title: item.title,
      publishedAt: item.at,
    });
  }
  return out;
}

function imageFrom(items: Item[]): string | null {
  const ranked = items
    .filter((item) => isHttp(item.image))
    .slice()
    .sort(compareCanonical);
  return ranked[0]?.image ?? null;
}

function attachHistory(items: Item[], seen: SeenRecord[], idf: Map<string, number>) {
  const ghosts = seen.map((record) => ({ record, item: itemFromSeen(record) }));
  for (const item of items) {
    for (const ghost of ghosts) {
      if (ghost.record.urlKey && ghost.record.urlKey === item.features.urlKey) continue;
      const link = bestLink(item, ghost.item, idf);
      if (!link) continue;
      item.history.push({ record: ghost.record, ...link });
    }
  }
}

function bestLink(
  left: Item,
  right: Item,
  idf: Map<string, number>,
): { stage: Exclude<DedupStage, "none">; score: number; borderline: boolean } | null {
  const exact = exactLink(left.features, right.features);
  if (exact) return { stage: "exact", ...exact };
  const fact = factLink(left.features, right.features);
  if (fact) return { stage: "fact", ...fact };
  const fuzzy = fuzzyLink(left.features, right.features, idf, DEDUP.fuzzyWindowMs);
  if (fuzzy) return { stage: "fuzzy", ...fuzzy };
  return null;
}

function itemFromSeen(record: SeenRecord): Item {
  const post: DedupPost = {
    id: record.urlKey || record.url,
    at: record.publishedAt,
    text: record.title,
    url: record.url,
    source: record.source,
    sourceTitle: record.sourceTitle,
    title: record.title,
    lead: "",
    fingerprint: "",
    kind: record.kind,
    image: record.image,
    forwardedFrom: record.forwarded ? { name: record.sourceTitle, url: record.forwardUrl } : null,
    afisha: record.events ?? [],
    outages: record.outages ?? [],
  };
  const features = buildFeatures(post);
  features.textKey = record.textKey;
  features.shingles = new Set(record.shingles ?? []);
  features.tokens = record.tokens ?? [];
  features.entities = new Set(record.entities ?? []);
  features.numbers = new Set(record.numbers ?? []);
  features.urlKey = record.urlKey;
  features.forwardUrl = record.forwardUrl;
  features.forwarded = record.forwarded;
  features.words = Math.max(features.words, features.tokens.length);
  return {
    ...post,
    features,
    alsoReported: [],
    dedup: { clusterId: record.clusterId, stage: "none", score: 1, borderline: false },
    history: [],
    originals: [],
  };
}

function glueHistory(items: Item[], now: number, freshWithinMs: number | undefined): Item[] {
  const owners = new Map<string, number[]>();
  items.forEach((item, index) => {
    const ids = new Set(
      item.history
        .filter((hit) => !hit.borderline && hit.record.clusterId)
        .map((hit) => hit.record.clusterId),
    );
    for (const id of ids) {
      const list = owners.get(id);
      if (list) list.push(index);
      else owners.set(id, [index]);
    }
  });
  const parent = items.map((_, index) => index);
  const find = (index: number): number => {
    let cursor = index;
    while (parent[cursor] !== cursor) {
      parent[cursor] = parent[parent[cursor] as number] as number;
      cursor = parent[cursor] as number;
    }
    return cursor;
  };
  for (const indexes of owners.values()) {
    for (let i = 1; i < indexes.length; i++) {
      const a = find(indexes[0] as number);
      const b = find(indexes[i] as number);
      if (a !== b) parent[b] = a;
    }
  }
  const groups = new Map<number, Item[]>();
  items.forEach((item, index) => {
    const root = find(index);
    const list = groups.get(root);
    if (list) list.push(item);
    else groups.set(root, [item]);
  });
  return [...groups.values()].map((members) => {
    if (members.length === 1) return members[0] as Item;
    const stage = members.some((item) =>
      item.history.some((hit) => !hit.borderline && hit.stage === "exact"),
    )
      ? "exact"
      : members.some((item) => item.history.some((hit) => hit.stage === "fact"))
        ? "fact"
        : "fuzzy";
    const scores = members.flatMap((item) => item.history.map((hit) => hit.score));
    const borderline = members.some((item) => item.history.some((hit) => hit.borderline));
    return collapse(members, stage, Math.min(...scores, 1), borderline, now, freshWithinMs);
  });
}

function finishHistory(item: Item): Item {
  const hits = leaves(item).flatMap((leafItem) => leafItem.history);
  const firm = hits
    .filter((hit) => !hit.borderline)
    .sort((a, b) => a.record.seenAt - b.record.seenAt);
  const visible = firm.length ? firm : hits;
  const stage =
    item.dedup.stage === "none" && visible[0] ? visible.slice().sort(byStrength)[0] : null;
  const known = new Set(item.alsoReported.map((entry) => canonicalUrl(entry.url)));
  known.add(item.features.urlKey);
  const reported = [...item.alsoReported];
  let image = item.image;
  let afisha = item.afisha;
  let outages = item.outages;
  for (const hit of visible) {
    const key = hit.record.urlKey || canonicalUrl(hit.record.url);
    if (!key || known.has(key)) continue;
    known.add(key);
    reported.push({
      source: hit.record.sourceTitle || hit.record.source,
      url: hit.record.url,
      title: hit.record.title,
      publishedAt: hit.record.publishedAt,
    });
    if (!isHttp(image) && isHttp(hit.record.image)) image = hit.record.image;
    afisha = mergeEvents(afisha, hit.record.events ?? []);
    outages = mergeOutageList(outages, hit.record.outages ?? []);
  }
  return {
    ...item,
    image,
    afisha,
    outages,
    alsoReported: reported,
    dedup: {
      clusterId: firm[0]?.record.clusterId || item.dedup.clusterId,
      stage: stage?.stage ?? item.dedup.stage,
      score: stage ? round(stage.score) : item.dedup.score,
      borderline: item.dedup.borderline || (item.dedup.stage === "none" && !!stage?.borderline),
    },
  };
}

function byStrength(a: Hist, b: Hist): number {
  const rank = { exact: 0, fact: 1, fuzzy: 2 };
  return rank[a.stage] - rank[b.stage] || b.score - a.score;
}

function remember(items: Item[], previous: SeenRecord[], now: number): SeenRecord[] {
  const byUrl = new Map<string, SeenRecord>();
  for (const record of previous) {
    if (now - record.seenAt > DEDUP.seenTtlMs) continue;
    if (record.urlKey) byUrl.set(record.urlKey, record);
  }
  for (const item of items) {
    for (const leafItem of leaves(item)) {
      const record = toSeen(leafItem, item.dedup.clusterId, now);
      if (!record.urlKey) continue;
      byUrl.set(record.urlKey, record);
    }
    for (const hit of leaves(item).flatMap((leafItem) => leafItem.history)) {
      const kept = byUrl.get(hit.record.urlKey);
      if (!kept) continue;
      kept.seenAt = now;
      kept.clusterId = item.dedup.clusterId;
    }
  }
  return [...byUrl.values()].sort((a, b) => b.seenAt - a.seenAt).slice(0, DEDUP.seenMaxRecords);
}

function toSeen(item: Item, clusterId: string, now: number): SeenRecord {
  return {
    clusterId,
    url: item.url,
    urlKey: item.features.urlKey,
    source: item.source,
    sourceTitle: item.sourceTitle,
    title: item.title,
    publishedAt: item.at,
    textKey: item.features.textKey,
    shingles: [...item.features.shingles].slice(0, 100),
    tokens: item.features.tokens.slice(0, 80),
    entities: [...item.features.entities].slice(0, 40),
    numbers: [...item.features.numbers].slice(0, 40),
    forwarded: item.features.forwarded,
    forwardUrl: item.features.forwardUrl,
    tier: tierOf(item),
    image: isHttp(item.image) ? item.image : null,
    kind: item.kind,
    events: item.afisha,
    outages: item.outages,
    seenAt: now,
  };
}

function summarize(
  before: number,
  items: Item[],
  outagesBefore: number,
  afishaBefore: number,
): DedupStats {
  const merged = items.filter((item) => item.alsoReported.length > 0);
  const stages = { exact: 0, fact: 0, fuzzy: 0 };
  for (const item of merged) {
    if (
      item.dedup.stage === "exact" ||
      item.dedup.stage === "fact" ||
      item.dedup.stage === "fuzzy"
    ) {
      stages[item.dedup.stage] += 1;
    }
  }
  const exampleOf = (item: Item): DedupExample => ({
    clusterId: item.dedup.clusterId,
    stage: item.dedup.stage,
    score: item.dedup.score,
    borderline: item.dedup.borderline,
    title: item.title,
    source: item.sourceTitle || item.source,
    also: item.alsoReported.map((entry) => ({
      source: entry.source,
      title: entry.title,
      url: entry.url,
      publishedAt: entry.publishedAt,
    })),
  });
  return {
    before,
    after: items.length,
    clusters: merged.length,
    borderline: items.filter((item) => item.dedup.borderline).length,
    stages,
    outagesBefore,
    outagesAfter: items.reduce((sum, item) => sum + item.outages.length, 0),
    afishaBefore,
    afishaAfter: items.reduce((sum, item) => sum + item.afisha.length, 0),
    examples: merged
      .filter((item) => !item.dedup.borderline)
      .slice(0, 20)
      .map(exampleOf),
    borderlineExamples: merged
      .filter((item) => item.dedup.borderline)
      .slice(0, 12)
      .map(exampleOf),
  };
}

function toMember(item: Item): DedupPost {
  return {
    id: item.id,
    at: item.at,
    text: item.text,
    url: item.url,
    source: item.source,
    sourceTitle: item.sourceTitle,
    image: item.image ?? null,
    forwardedFrom: item.forwardedFrom ?? null,
    kind: item.kind,
    title: item.title,
    lead: item.lead,
    fingerprint: item.fingerprint,
    outages: item.outages,
    afisha: item.afisha,
  };
}

function publish(item: Item): PublishedItem {
  const published: PublishedItem = {
    id: item.id,
    at: item.at,
    text: item.text,
    url: item.url,
    source: item.source,
    sourceTitle: item.sourceTitle,
    image: item.image ?? null,
    forwardedFrom: item.forwardedFrom ?? null,
    kind: item.kind,
    title: item.title,
    lead: item.lead,
    fingerprint: item.fingerprint,
    outages: item.outages,
    afisha: item.afisha,
    alsoReported: item.alsoReported,
    dedup: item.dedup,
  };
  const members = leaves(item);
  if (item.dedup.borderline && members.length > 1) published.members = members.map(toMember);
  return published;
}

function timeOf(item: { at: string }): number {
  const value = Date.parse(item.at);
  return Number.isNaN(value) ? Number.POSITIVE_INFINITY : value;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
