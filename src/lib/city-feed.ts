import { extractAfisha, type AfishaEvent } from "./extract/events.ts";
import { extractOutages, type Outage } from "./extract/outages.ts";
import { classify as geoClassify } from "./geo/match.ts";

export type Kind = "water" | "power" | "road" | "transport" | "afisha" | "news";

export type RawPost = {
  id: string;
  at: string;
  text: string;
  url: string;
  source: string;
  sourceTitle: string;
};

export type CityItem = RawPost & {
  kind: Kind;
  title: string;
  lead: string;
  fingerprint: string;
};

export type SlotView = {
  state: "yes" | "no" | "unknown";
  line: string;
  url?: string;
};

export type DigestOutage = Outage & { url: string; source: string };
export type DigestAfisha = AfishaEvent & { url: string; source: string };

export type FeedBatch = {
  source: string;
  title: string;
  cityOnly: boolean;
  html?: string;
  posts?: RawPost[];
  error?: string;
};

export type CityDigest = {
  updatedAt: string;
  dropped: number;
  sources: { id: string; title: string; ok: boolean; note?: string }[];
  items: CityItem[];
  slots: { water: SlotView; power: SlotView; road: SlotView };
  events: { title: string; when: string; url: string }[];
  outages: DigestOutage[];
  afisha: DigestAfisha[];
};

const AD = /реклама|промокод|\berid\b/i;
const FRESH_MS = 4 * 24 * 60 * 60 * 1000;
const LIST_MS = 14 * 24 * 60 * 60 * 1000;

const SOURCE_RANK: Record<string, number> = { Push_kaa: 2, krasnonews: 1 };

export function decodeEntities(value: string): string {
  let out = value.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "");
  const named: [string, string][] = [
    ["quot", '"'],
    ["apos", "'"],
    ["amp", "&"],
    ["lt", "<"],
    ["gt", ">"],
    ["nbsp", " "],
  ];
  for (let i = 0; i < 2; i++) {
    let next = out.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
    for (const [name, ch] of named) next = next.replaceAll("&" + name + ";", ch);
    if (next === out) break;
    out = next;
  }
  return out.replace(/\u00a0/g, " ");
}

export function parseTelegram(html: string, source: string, sourceTitle: string): RawPost[] {
  const posts: RawPost[] = [];
  for (const block of html.split("tgme_widget_message_wrap").slice(1)) {
    const id = block.match(/data-post="([^"]+)"/)?.[1];
    const at = block.match(/<time[^>]*datetime="([^"]+)"/)?.[1];
    const raw = block.match(/class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/)?.[1];
    if (!id || !at || !raw) continue;
    const text = decodeEntities(raw)
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    posts.push({
      id,
      at,
      text,
      url: `https://t.me/${id}`,
      source,
      sourceTitle,
    });
  }
  return posts;
}

export function fingerprint(text: string): string {
  return text
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/[^a-zа-я0-9]+/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 220);
}

export function classify(text: string): Kind {
  const t = text.toLowerCase().replace(/ё/g, "е");
  const word = (body: string) => new RegExp(`(?:^|[^а-я])(?:${body})`, "i").test(t);
  if (
    word("электричеств|электроэнерг|электроснаб|обесточ") ||
    /без света|свет[ае] не будет/.test(t)
  )
    return "power";
  if (word("вод[аыуеой]|хвс|гвс|водоканал|водоснаб|котельн|теплоснаб|отоплен")) return "water";
  if (word("перекры|объезд|асфальт") || /проезд закры|ремонт дорог/.test(t)) return "road";
  if (word("автобус|электричк|электропоезд|тариф|маршрут") || /общественн\w+ транспорт/.test(t))
    return "transport";
  if (word("елк|выставк|концерт|ярмарк|спектакл") || /приглаша|состоится|мастер-класс/.test(t))
    return "afisha";
  return "news";
}

function titleOf(text: string): { title: string; lead: string } {
  const flat = text.replace(/\s+/g, " ").trim();
  const cut = flat.split(/(?<=[.!?])\s+/)[0] ?? flat;
  const title = (cut.length > 140 ? `${cut.slice(0, 137)}…` : cut) || "Сообщение";
  const lead = flat.slice(title.replace(/…$/, "").length).trim() || flat;
  return { title, lead: lead.slice(0, 280) };
}

export function keepPost(post: RawPost, cityOnly: boolean): boolean {
  if (AD.test(post.text)) return false;
  if (post.text.replace(/\s/g, "").length < 40) return false;
  // cityOnly — районный канал (Push_kaa): голое «Красноармейск» не проходит.
  // Местный канал (cityOnly=false) получает assume_local_source.
  return geoClassify(post.text, { assume_local_source: !cityOnly }).is_krasnoarmeysk;
}

export function dedupe(posts: RawPost[]): { items: CityItem[]; dropped: number } {
  const byPrint = new Map<string, CityItem>();
  const seenId = new Set<string>();
  let dropped = 0;
  const sorted = [...posts].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  for (const post of sorted) {
    if (seenId.has(post.id)) {
      dropped += 1;
      continue;
    }
    seenId.add(post.id);
    const print = fingerprint(post.text);
    if (!print) continue;
    const next: CityItem = {
      ...post,
      ...titleOf(post.text),
      kind: classify(post.text),
      fingerprint: print,
    };
    const prev = byPrint.get(print);
    if (!prev) {
      byPrint.set(print, next);
      continue;
    }
    dropped += 1;
    const prevRank = SOURCE_RANK[prev.source] ?? 0;
    const nextRank = SOURCE_RANK[next.source] ?? 0;
    if (nextRank > prevRank) byPrint.set(print, next);
  }
  const items = [...byPrint.values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return { items, dropped };
}

function slotLine(item: CityItem | undefined, sourceOk: boolean, quiet: string): SlotView {
  if (item) {
    const line = item.text.replace(/\s+/g, " ").trim();
    return {
      state: "yes",
      line: line.length > 110 ? `${line.slice(0, 107)}…` : line,
      url: item.url,
    };
  }
  if (!sourceOk) return { state: "unknown", line: "Источник не ответил" };
  return { state: "no", line: quiet };
}

function postsOf(batch: FeedBatch): RawPost[] {
  if (batch.posts) return batch.posts;
  if (batch.html) return parseTelegram(batch.html, batch.source, batch.title);
  return [];
}

function collect<T>(items: CityItem[], read: (item: CityItem) => T[]): T[] {
  const out: T[] = [];
  for (const item of items) {
    try {
      out.push(...read(item));
    } catch {
      // один кривой текст не роняет всю сводку
    }
  }
  return out;
}

export function buildDigest(batches: FeedBatch[], now = Date.now()): CityDigest {
  const sources = batches.map((batch) => ({
    id: batch.source,
    title: batch.title,
    ok: !batch.error && (Boolean(batch.html) || batch.posts !== undefined),
    note: batch.error,
  }));
  const raw: RawPost[] = [];
  for (const batch of batches) {
    for (const post of postsOf(batch)) {
      if (keepPost(post, batch.cityOnly)) raw.push(post);
    }
  }
  const { items: unique, dropped } = dedupe(raw);
  const items = unique.filter((item) => now - Date.parse(item.at) < LIST_MS);
  const fresh = (kind: Kind) =>
    items.find((item) => item.kind === kind && now - Date.parse(item.at) < FRESH_MS);
  const anyOk = sources.some((source) => source.ok);
  const events = items
    .filter((item) => item.kind === "afisha")
    .slice(0, 6)
    .map((item) => ({
      title: item.title,
      when: new Date(item.at).toLocaleString("ru-RU", {
        day: "numeric",
        month: "long",
        hour: "2-digit",
        minute: "2-digit",
      }),
      url: item.url,
    }));
  const outages = collect(items, (item) =>
    extractOutages(item.text, item.at).map((outage) => ({
      ...outage,
      url: item.url,
      source: item.source,
    })),
  );
  const afisha = collect(items, (item) =>
    extractAfisha(item.text, item.at).map((event) => ({
      ...event,
      url: item.url,
      source: item.source,
    })),
  );
  return {
    updatedAt: new Date(now).toISOString(),
    dropped,
    sources,
    items: items.slice(0, 30),
    slots: {
      water: slotLine(fresh("water"), anyOk, "Свежих сообщений о воде нет"),
      power: slotLine(fresh("power"), anyOk, "Свежих сообщений о свете нет"),
      road: slotLine(fresh("road"), anyOk, "Свежих сообщений о дорогах нет"),
    },
    events,
    outages: outages.slice(0, 40),
    afisha: afisha.slice(0, 30),
  };
}
