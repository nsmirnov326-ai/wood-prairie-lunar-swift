import {
  dedupePrepared,
  type AlsoReported,
  type DedupInfo,
  type DedupPost,
  type DedupStats,
  type SeenStore,
} from "./dedup/index.ts";
import { extractAfisha, type AfishaEvent } from "./extract/events.ts";
import { extractOutages, type Outage } from "./extract/outages.ts";
import { acceptForScope, type SourceScope } from "./geo/match.ts";
import { isHiddenPromo } from "./ads.ts";
import { splitSentences } from "./sentences.ts";
import { isForeignArticleUrl, isPushkinoArticleUrl } from "./sources/article.ts";

export type { SourceScope };

export type Kind = "water" | "power" | "road" | "transport" | "afisha" | "news";

export type ForwardedFrom = {
  name: string;
  url: string | null;
};

export type RawPost = {
  id: string;
  at: string;
  text: string;
  url: string;
  source: string;
  sourceTitle: string;
  image?: string | null;
  forwardedFrom?: ForwardedFrom | null;
  /** Рубрика, тег или путь статьи. foreign важнее, чем раздел источника. */
  section?: "pushkino" | "foreign";
};

/** Участник пограничного кластера. Нужен, чтобы модель могла разъединить разные сюжеты. */
export type CityMember = {
  id: string;
  at: string;
  text: string;
  url: string;
  source: string;
  sourceTitle: string;
  image: string | null;
  forwardedFrom: ForwardedFrom | null;
  kind: Kind;
  title: string;
  lead: string;
  fingerprint: string;
  outages: Outage[];
  afisha: AfishaEvent[];
};

export type CityItem = RawPost & {
  kind: Kind;
  title: string;
  lead: string;
  fingerprint: string;
  alsoReported: AlsoReported[];
  dedup: DedupInfo;
  members?: CityMember[];
  /** Полный пересказ. Пусто — на странице остаётся исходный текст. */
  rewrite?: string | null;
};

export type SlotView = {
  state: "yes" | "no" | "unknown";
  line: string;
  url?: string;
};

export type DigestOutage = Outage & {
  url: string;
  source: string;
  alsoReported: AlsoReported[];
  dedup: DedupInfo;
};
export type DigestAfisha = AfishaEvent & {
  url: string;
  source: string;
  alsoReported: AlsoReported[];
  dedup: DedupInfo;
};

export type FeedBatch = {
  source: string;
  title: string;
  scope: SourceScope;
  html?: string;
  posts?: RawPost[];
  error?: string;
};

export type CityDigest = {
  updatedAt: string;
  dropped: number;
  sources: { id: string; title: string; ok: boolean; note?: string }[];
  items: CityItem[];
  /** Все свежие материалы окна ленты. `items` — только 30 строк главной. */
  catalog?: CityItem[];
  slots: { water: SlotView; power: SlotView; road: SlotView };
  events: { title: string; when: string; url: string }[];
  outages: DigestOutage[];
  afisha: DigestAfisha[];
  dedupStats: DedupStats;
};

export type DigestOptions = {
  seen?: SeenStore;
};

/** Пост, прошедший геокодер, экстракторы и дедуп, ещё до усечения сводки. */
export type PassedPost = {
  item: CityItem;
  outages: Outage[];
  afisha: AfishaEvent[];
};

const passedPosts = new WeakMap<CityDigest, PassedPost[]>();

function bareOutage(outage: Outage): Outage {
  return {
    type: outage.type,
    dates: outage.dates,
    timeFrom: outage.timeFrom,
    timeTo: outage.timeTo,
    places: outage.places,
    title: outage.title,
  };
}

function bareEvent(event: AfishaEvent): AfishaEvent {
  return {
    title: event.title,
    date: event.date,
    time: event.time,
    place: event.place,
    age: event.age,
    price: event.price,
  };
}

/**
 * Все материалы этого обхода, а не только 30 строк на главной.
 * С дискового кэша WeakMap пуст — тогда берём то, что лежит в самой сводке.
 */
export function digestPassed(digest: CityDigest): PassedPost[] {
  const found = passedPosts.get(digest);
  if (found) return found;
  const items = digest.catalog?.length ? digest.catalog : digest.items;
  return items.map((item) => ({
    item,
    outages: digest.outages.filter((outage) => outage.url === item.url).map(bareOutage),
    afisha: digest.afisha.filter((event) => event.url === item.url).map(bareEvent),
  }));
}

const FRESH_MS = 4 * 24 * 60 * 60 * 1000;
const LIST_MS = 14 * 24 * 60 * 60 * 1000;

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
    const forwardHref = block.match(
      /tgme_widget_message_forwarded_from_name[^>]*href="([^"]+)"/i,
    )?.[1];
    const forwardName = decodeEntities(
      block.match(/tgme_widget_message_forwarded_from_name[^>]*>([^<]*)/i)?.[1] ?? "",
    ).trim();
    const imageRaw =
      block.match(
        /tgme_widget_message_photo_wrap[^>]*background-image:\s*url\('([^']+)'\)/i,
      )?.[1] ??
      block.match(
        /tgme_widget_message_photo_wrap[^>]*background-image:\s*url\(&quot;([^&]+)&quot;\)/i,
      )?.[1] ??
      null;
    posts.push({
      id,
      at,
      text,
      url: `https://t.me/${id}`,
      source,
      sourceTitle,
      image: imageRaw && /^https?:\/\//i.test(imageRaw) ? imageRaw : null,
      forwardedFrom: forwardName
        ? { name: forwardName, url: forwardHref ? absoluteHttp(forwardHref) : null }
        : null,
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
  const discussion = word("обсужда|жалуют|спорят|подскажите") || /можно ли/.test(t);
  const event =
    word("елк|утренник|выставк|концерт|ярмарк|спектакл|афиш|мероприят|программ|праздник|фестивал|кинопоказ") ||
    /приглаша|состоится|мастер-класс|вход свободн/.test(t);
  if (event && !discussion) return "afisha";
  if (
    word("хвс|гвс|водоканал|водоснаб|котельн|теплоснаб|отоплен") ||
    (word("вод[аыуеой]") && /не будет|отключ|авари|ремонт|без воды|приостанов|подач/.test(t))
  )
    return "water";
  if (word("перекры|объезд|асфальт") || /проезд закры|ремонт дорог/.test(t)) return "road";
  if (
    word("автобус|электричк|электропоезд|тариф") ||
    /общественн\w+ транспорт/.test(t) ||
    (word("маршрут") && /автобус|рейс|остановк|расписан|проезд/.test(t))
  )
    return "transport";
  return "news";
}

const HEADLINE_MAX = 90;

function tidyLine(value: string): string {
  return value.replace(/[ \t]+/g, " ").replace(/\s+/g, " ").trim();
}

/** Обрезка по границе слова, без многоточия и без хвоста следующего абзаца. */
function cutAtWord(text: string, max: number): string {
  const flat = tidyLine(text);
  if (flat.length <= max) return flat;
  const slice = flat.slice(0, max + 1);
  const space = slice.lastIndexOf(" ");
  const cut = (space >= 40 ? slice.slice(0, space) : flat.slice(0, max)).trim();
  return cut.replace(/[.,:;–—-]+$/u, "").trim() || cut;
}

/**
 * Заголовок, пока модель не дала свой.
 * Берём первую строку источника (заголовок РИАМО/REGIONS или жирная строка Telegram),
 * не склеивая её со следующим абзацем. Длинную строку режем по слову около 90 знаков.
 */
/** Склеенный или обрезанный многоточием заголовок заменяем выводом из первой строки. */
export function shownHeadline(title: string, text: string): string {
  const flat = title.replace(/\s+/g, " ").trim();
  const blocks = text
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean);
  const second = tidyLine((blocks[1] ?? "").split("\n")[0] ?? "").slice(0, 24);
  const glued = second.length > 12 && flat.includes(second);
  if (!glued && !flat.endsWith("…") && !flat.endsWith("...") && flat.length <= HEADLINE_MAX) return flat;
  return fallbackHeadline(text);
}

export function fallbackHeadline(text: string): string {
  const normalized = text.replace(/\r\n/g, "\n").replace(/\u00a0/g, " ").trim();
  if (!normalized) return "Сообщение";
  const blocks = normalized.split(/\n{2,}/).map((part) => part.trim()).filter(Boolean);
  const firstBlock = blocks[0] ?? normalized;
  const firstLine = tidyLine((firstBlock.split("\n")[0] ?? firstBlock).trim());
  if (!firstLine) return "Сообщение";
  const sentence = splitSentences(firstLine)[0]?.trim() ?? firstLine;
  if (sentence.length > 0 && sentence.length <= HEADLINE_MAX) return sentence;
  if (firstLine.length <= HEADLINE_MAX) return firstLine;
  return cutAtWord(firstLine, HEADLINE_MAX);
}

/** Убирает заголовок из начала текста, если первая строка его повторяет. */
export function withoutRepeatedHeadline(title: string, text: string): string {
  const normalized = text.replace(/\r\n/g, "\n").replace(/\u00a0/g, " ").trim();
  const head = tidyLine(title).replace(/…+$/u, "").trim();
  if (!head || !normalized) return normalized;
  const parts = normalized.split(/\n{2,}/);
  const first = parts[0] ?? "";
  const lines = first.split("\n");
  const firstLine = tidyLine(lines[0] ?? "");
  const firstFlat = tidyLine(first);
  if (firstFlat === head) return parts.slice(1).join("\n\n").trim();
  if (firstLine === head) {
    const rest = lines.slice(1).join("\n").trim();
    return [rest, ...parts.slice(1)].filter(Boolean).join("\n\n").trim();
  }
  return normalized;
}

function titleOf(text: string): { title: string; lead: string } {
  const title = fallbackHeadline(text);
  const rest = withoutRepeatedHeadline(title, text).replace(/\s+/g, " ").trim();
  const sentence = splitSentences(rest)[0]?.trim() ?? rest;
  const lead = sentence.length > 280 ? `${sentence.slice(0, 277).trimEnd()}…` : sentence;
  return { title, lead: lead || title };
}

function placeSection(post: RawPost): RawPost["section"] {
  if (post.section === "foreign" || isForeignArticleUrl(post.url)) return "foreign";
  if (post.section === "pushkino" || isPushkinoArticleUrl(post.url)) return "pushkino";
  return undefined;
}

/** Областная лента с пушкинской рубрикой/путём читается как районная. */
export function effectiveScope(scope: SourceScope, section: RawPost["section"]): SourceScope {
  if (section === "pushkino" && (scope === "region" || scope === "federal")) return "district";
  return scope;
}

const KRAFT_BOT = /(^|[^\p{L}])бот(?:а|у|ом|е|ы|ов|ам|ами|ах)?(?=$|[^\p{L}])/iu;

/** Пост Крафта, где отдельно сказано «бот». Другие источники не трогаем. */
export function kraftyouBotPost(source: string, title: string, text: string): boolean {
  if (source !== "kraftyou") return false;
  return KRAFT_BOT.test(`${title}\n${text}`);
}

export function keepPost(post: RawPost, scope: SourceScope): boolean {
  if (kraftyouBotPost(post.source, "", post.text)) return false;
  if (isHiddenPromo(post.text)) return false;
  if (post.text.replace(/\s/g, "").length < 40) return false;
  const section = placeSection(post);
  if (section === "foreign") return false;
  return acceptForScope(post.text, effectiveScope(scope, section));
}

function absoluteHttp(value: string): string | null {
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith("//")) return `https:${value}`;
  return null;
}

function preparePost(post: RawPost) {
  let outages: Outage[] = [];
  let afisha: AfishaEvent[] = [];
  try {
    outages = extractOutages(post.text, post.at);
  } catch {
    outages = [];
  }
  try {
    afisha = extractAfisha(post.text, post.at);
  } catch {
    afisha = [];
  }
  return {
    ...post,
    ...titleOf(post.text),
    kind: classify(post.text),
    fingerprint: fingerprint(post.text),
    outages,
    afisha,
  };
}

function asKind(value: string): Kind {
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

function toCityMember(post: DedupPost): CityMember {
  return {
    id: post.id,
    at: post.at,
    text: post.text,
    url: post.url,
    source: post.source,
    sourceTitle: post.sourceTitle,
    image: post.image ?? null,
    forwardedFrom: post.forwardedFrom
      ? { name: post.forwardedFrom.name, url: post.forwardedFrom.url ?? null }
      : null,
    kind: asKind(post.kind),
    title: post.title,
    lead: post.lead,
    fingerprint: post.fingerprint,
    outages: post.outages,
    afisha: post.afisha,
  };
}

function toCityItem(
  post: ReturnType<typeof preparePost> & {
    alsoReported: AlsoReported[];
    dedup: DedupInfo;
    members?: DedupPost[];
  },
): CityItem {
  const item: CityItem = {
    id: post.id,
    at: post.at,
    text: post.text,
    url: post.url,
    source: post.source,
    sourceTitle: post.sourceTitle,
    image: post.image ?? null,
    forwardedFrom: post.forwardedFrom ?? null,
    kind: post.kind,
    title: post.title,
    lead: post.lead,
    fingerprint: post.fingerprint,
    alsoReported: post.alsoReported,
    dedup: post.dedup,
  };
  if (post.members?.length) item.members = post.members.map(toCityMember);
  return item;
}

export function dedupe(posts: RawPost[]): { items: CityItem[]; dropped: number } {
  const result = dedupePrepared(posts.map(preparePost), { stages: ["exact"] });
  return {
    items: result.items.map((item) =>
      toCityItem(
        item as ReturnType<typeof preparePost> & { alsoReported: AlsoReported[]; dedup: DedupInfo },
      ),
    ),
    dropped: result.dropped,
  };
}

function slotLine(item: CityItem | undefined, sourceOk: boolean, quiet: string): SlotView {
  if (item) {
    return {
      state: "yes",
      line: shownHeadline(item.title, item.text),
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

export function buildDigest(
  batches: FeedBatch[],
  now = Date.now(),
  options: DigestOptions = {},
): CityDigest {
  const sources = batches.map((batch) => ({
    id: batch.source,
    title: batch.title,
    ok: !batch.error && (Boolean(batch.html) || batch.posts !== undefined),
    note: batch.error,
  }));
  const raw: RawPost[] = [];
  for (const batch of batches) {
    for (const post of postsOf(batch)) {
      if (keepPost(post, batch.scope)) raw.push(post);
    }
  }
  const deduped = dedupePrepared(raw.map(preparePost), {
    now,
    seen: options.seen,
    freshWithinMs: LIST_MS,
  });
  const freshItems = deduped.items.filter((item) => now - Date.parse(item.at) < LIST_MS);
  const asItem = (item: (typeof freshItems)[number]) =>
    toCityItem(
      item as ReturnType<typeof preparePost> & { alsoReported: AlsoReported[]; dedup: DedupInfo },
    );
  const passed: PassedPost[] = freshItems.map((item) => ({
    item: asItem(item),
    outages: item.outages,
    afisha: item.afisha,
  }));
  const listed = passed.map((row) => row.item);
  const fresh = (kind: Kind) =>
    listed.find((item) => item.kind === kind && now - Date.parse(item.at) < FRESH_MS);
  const anyOk = sources.some((source) => source.ok);
  const events = listed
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
  const outages: DigestOutage[] = freshItems.flatMap((item) =>
    item.outages.map((outage) => ({
      ...outage,
      url: item.url,
      source: item.source,
      alsoReported: item.alsoReported,
      dedup: item.dedup,
    })),
  );
  const afisha: DigestAfisha[] = freshItems.flatMap((item) =>
    item.afisha.map((event) => ({
      ...event,
      url: item.url,
      source: item.source,
      alsoReported: item.alsoReported,
      dedup: item.dedup,
    })),
  );
  const digest: CityDigest = {
    updatedAt: new Date(now).toISOString(),
    dropped: deduped.dropped,
    sources,
    items: listed.slice(0, 30),
    catalog: listed,
    slots: {
      water: slotLine(fresh("water"), anyOk, "Свежих сообщений о воде нет"),
      power: slotLine(fresh("power"), anyOk, "Свежих сообщений о свете нет"),
      road: slotLine(fresh("road"), anyOk, "Свежих сообщений о дорогах нет"),
    },
    events,
    outages: outages.slice(0, 40),
    afisha: afisha.slice(0, 30),
    dedupStats: deduped.stats,
  };
  passedPosts.set(digest, passed);
  return digest;
}
