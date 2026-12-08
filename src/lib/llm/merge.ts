import type { CityDigest, CityItem, CityMember, Kind } from "../city-feed.ts";
import type { PageBundle, PageOrigin } from "../digest-view.ts";
import { presentDigest } from "../digest-view.ts";
import { endsWithAbbrevOrInitial, splitSentences } from "../sentences.ts";
import {
  GUARD_VERSION,
  categoryChangeAllowed,
  rewriteCutsOff,
  rewriteInventsFacts,
} from "./guard.ts";
import type { LlmCategory, LlmSnapshot, StoredItem } from "./results.ts";

const QUIET = {
  water: "Свежих сообщений о воде нет",
  power: "Свежих сообщений о свете нет",
  road: "Свежих сообщений о дорогах нет",
} as const;

export function clampHeadline(value: string): string {
  const flat = value.replace(/\s+/g, " ").trim();
  if (flat.length <= 90) return flat;
  return `${flat.slice(0, 89).trimEnd()}…`;
}

export function clampLead(value: string): string {
  const flat = value.replace(/\s+/g, " ").trim();
  const parts = splitSentences(flat).filter(Boolean);
  const short = (parts.length > 3 ? parts.slice(0, 3).join(" ") : flat).trim();
  if (short.length <= 600) return short;
  return `${short.slice(0, 599).trimEnd()}…`;
}

function kindFromCategory(category: LlmCategory, current: Kind): Kind {
  if (category === "news" || category === "объявления") return "news";
  if (category === "other") return current;
  if (category === "жкх") return current === "water" || current === "power" ? current : "water";
  if (category === "транспорт") {
    return current === "road" || current === "transport" ? current : "transport";
  }
  if (category === "афиша") return "afisha";
  return current;
}

function keepRewrite(
  source: string,
  raw: string | null,
  clamp: (value: string) => string,
  stale: boolean,
): string | null {
  if (!raw?.trim()) return null;
  const clamped = clamp(raw);
  if (endsWithAbbrevOrInitial(clamped)) return null;
  if (stale && rewriteCutsOff(source, clamped)) return null;
  return clamped;
}

function sourceGrew(item: CityItem, stored: StoredItem): boolean {
  const known = stored.sourceChars ?? 0;
  return known > 0 && item.text.length - known > 400 && item.text.length > known * 1.35;
}

/**
 * Старая запись (другая версия охраны) сверяется с сырым текстом ещё раз.
 * Проваленный заголовок, лид или рубрика не подставляются: на странице остаётся оригинал.
 * Полного текста у старой версии нет — пока модель не перепишет его заново, страница
 * показывает исходник. Запрос к модели ставит проход редактуры, не это чтение.
 */
function applyStored(item: CityItem, stored: StoredItem | undefined, now: number): CityItem {
  if (!stored || stored.fallback === "invalid") return item;
  const stale = (stored.guardVersion ?? 0) !== GUARD_VERSION;
  let headline = stored.fallback === "invented" ? null : stored.headline;
  let lead = stored.fallback === "invented" ? null : stored.lead;
  let body = stored.fallback === "invented" || stale || sourceGrew(item, stored) ? null : stored.body;
  let category = stored.category;
  if (stale && stored.fallback !== "invented" && (headline || lead)) {
    if (rewriteInventsFacts(item.text, `${headline ?? ""}\n${lead ?? ""}`)) {
      headline = null;
      lead = null;
    }
  }
  if (body && (rewriteCutsOff(item.text, body) || rewriteInventsFacts(item.text, body))) {
    if (rewriteInventsFacts(item.text, `${headline ?? ""}\n${lead ?? ""}\n${body}`)) {
      headline = null;
      lead = null;
    }
    body = null;
  }
  if (stale && category && !categoryChangeAllowed(item.kind, category, item.text, item.at, now)) {
    category = null;
  }
  const next: CityItem = { ...item, members: item.members };
  const title = keepRewrite(item.title, headline, clampHeadline, stale);
  const shownLead = keepRewrite(item.text, lead, clampLead, stale);
  if (title) next.title = title;
  if (shownLead) next.lead = shownLead;
  if (body?.trim()) next.rewrite = body.trim();
  if (category) next.kind = kindFromCategory(category, item.kind);
  return next;
}

function memberItem(member: CityMember, clusterId: string): CityItem {
  return {
    id: member.id,
    at: member.at,
    text: member.text,
    url: member.url,
    source: member.source,
    sourceTitle: member.sourceTitle,
    image: member.image,
    forwardedFrom: member.forwardedFrom,
    kind: member.kind,
    title: member.title,
    lead: member.lead,
    fingerprint: member.fingerprint,
    alsoReported: [],
    dedup: { clusterId: `${clusterId}:${member.id}`, stage: "none", score: 1, borderline: false },
  };
}

function touches(digest: CityDigest, snapshot: LlmSnapshot): boolean {
  return digest.items.some(
    (item) =>
      snapshot.items[item.id] || (item.dedup.borderline && snapshot.clusters[item.dedup.clusterId]),
  );
}

/**
 * Накладывает уже сохранённые правки на сырую сводку.
 * Пустой снимок возвращает тот же объект: страницы не меняются, пока модели нечего применить.
 * Даты, окна и адреса отключений и афиши остаются из regex, не из текста модели.
 */
export function applyLlmEdits(
  digest: CityDigest,
  snapshot: LlmSnapshot,
  now = Date.now(),
): CityDigest {
  if (!touches(digest, snapshot)) return digest;
  const hiddenUrls = new Set<string>();
  const splitUrls = new Set<string>();
  const nextItems: CityItem[] = [];
  const extraOutages: CityDigest["outages"] = [];
  const extraAfisha: CityDigest["afisha"] = [];

  for (const item of digest.items) {
    const stored = snapshot.items[item.id];
    if (stored?.verdict === "hide" && stored.fallback !== "invalid") {
      hiddenUrls.add(item.url);
      for (const member of item.members ?? []) hiddenUrls.add(member.url);
      continue;
    }
    const decision = snapshot.clusters[item.dedup.clusterId];
    if (decision && !decision.sameStory && (item.members?.length ?? 0) > 1) {
      splitUrls.add(item.url);
      for (const member of item.members ?? []) {
        const memberStored = member.id === item.id ? stored : snapshot.items[member.id];
        if (memberStored?.verdict === "hide" && memberStored.fallback !== "invalid") {
          hiddenUrls.add(member.url);
          continue;
        }
        const city = applyStored(memberItem(member, item.dedup.clusterId), memberStored, now);
        nextItems.push(city);
        for (const outage of member.outages) {
          extraOutages.push({
            ...outage,
            url: member.url,
            source: member.source,
            alsoReported: [],
            dedup: city.dedup,
          });
        }
        for (const event of member.afisha) {
          extraAfisha.push({
            ...event,
            url: member.url,
            source: member.source,
            alsoReported: [],
            dedup: city.dedup,
          });
        }
      }
      continue;
    }
    nextItems.push(applyStored(item, stored, now));
  }

  const dropUrl = (url: string) => hiddenUrls.has(url) || splitUrls.has(url);
  const quietSlot = (slot: CityDigest["slots"]["water"], line: string) =>
    slot.url && hiddenUrls.has(slot.url) ? { state: "no" as const, line } : slot;
  const slots = {
    water: quietSlot(digest.slots.water, QUIET.water),
    power: quietSlot(digest.slots.power, QUIET.power),
    road: quietSlot(digest.slots.road, QUIET.road),
  };

  return {
    ...digest,
    items: nextItems,
    slots,
    outages: [
      ...digest.outages.filter((outage) => !dropUrl(outage.url)),
      ...extraOutages.filter((outage) => !hiddenUrls.has(outage.url)),
    ],
    afisha: [
      ...digest.afisha.filter((event) => !dropUrl(event.url)),
      ...extraAfisha.filter((event) => !hiddenUrls.has(event.url)),
    ],
    events: digest.events
      .filter((event) => !dropUrl(event.url))
      .map((event) => {
        const item = nextItems.find((candidate) => candidate.url === event.url);
        return item ? { ...event, title: item.title } : event;
      }),
  };
}

export function pagesWithLlm(
  digest: CityDigest,
  snapshot: LlmSnapshot,
  now: number,
  origin: Exclude<PageOrigin, "static"> = "live",
): PageBundle {
  return presentDigest(applyLlmEdits(digest, snapshot, now), now, origin);
}
