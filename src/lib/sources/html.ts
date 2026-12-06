/**
 * Разбор HTML-лент. Один и тот же вид карточки, что у parseTelegram:
 * id, дата, текст, ссылка. Сеть сюда не ходит — только строка страницы.
 */

export type ParsedPost = {
  id: string;
  at: string;
  text: string;
  url: string;
};

const REGION_SKIP = new Set([
  "news",
  "articles",
  "video",
  "contacts",
  "cities",
  "about",
  "authors",
  "media-kit",
  "vacancies",
  "privacy-policy",
  "policy-personal-data",
  "copyright",
  "rss",
]);

export function htmlToText(value: string): string {
  let out = value.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(?:p|div|li|h[1-6]|tr)>/gi, "\n");
  out = out.replace(/<[^>]+>/g, " ");
  for (let pass = 0; pass < 2; pass++) {
    const next = out
      .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
      .replace(/&nbsp;/gi, " ")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&amp;/gi, "&");
    if (next === out) break;
    out = next;
  }
  return out
    .replace(/\u00a0|\u202f/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** «2026-12-04T14:32+0300» и «2026-12-06T10:30» → строка, которую понимает Date.parse. */
export function normalizeStamp(value: string | null | undefined): string | null {
  if (!value) return null;
  let stamp = value.trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(stamp)) stamp += ":00+03:00";
  else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(stamp)) stamp += "+03:00";
  else if (/[+-]\d{4}$/.test(stamp)) {
    stamp = stamp.replace(/([+-]\d{2})(\d{2})$/, "$1:$2");
    if (/T\d{2}:\d{2}[+-]/.test(stamp)) stamp = stamp.replace(/T(\d{2}:\d{2})([+-])/, "T$1:00$2");
  }
  if (Number.isNaN(Date.parse(stamp))) return null;
  return stamp;
}

export function parseRiamoPage(html: string): ParsedPost[] {
  const posts: ParsedPost[] = [];
  const seen = new Set<string>();
  for (const match of html.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/gi)) {
    const block = match[1] ?? "";
    const href = block.match(/href="(\/news\/[^"]+\/)"/)?.[1];
    if (!href || seen.has(href)) continue;
    const stamp = normalizeStamp(block.match(/datetime="([^"]+)"/i)?.[1]);
    const title = htmlToText(block.match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/i)?.[1] ?? "");
    const lead = htmlToText(block.match(/<h4\b[^>]*>([\s\S]*?)<\/h4>/i)?.[1] ?? "");
    if (!stamp || !title) continue;
    seen.add(href);
    const url = new URL(href, "https://riamo.ru/").href;
    posts.push({
      id: `riamo:${href}`,
      at: stamp,
      url,
      text: [title, lead].filter(Boolean).join("\n\n"),
    });
  }
  return posts;
}

type RegionCard = { url: string; title: string; lead: string; at: string };

function regionPath(pathname: string): { url: string; section: string } | null {
  const match = pathname.match(/^\/pushkino\/([a-z0-9-]+)\/([a-z0-9-]+)\/?$/);
  if (!match || REGION_SKIP.has(match[1] ?? "")) return null;
  return { url: `https://regions.ru${pathname.replace(/\/$/, "")}`, section: match[1] ?? "" };
}

function firstJsonString(window: string, key: string, minLength: number): string {
  const match = window.match(new RegExp(`"${key}"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"`));
  const value = (match?.[1] ?? "").replace(/\\"/g, '"').replace(/\\n/g, " ").trim();
  return value.length >= minLength ? value : "";
}

function parseRegionAnchors(html: string): RegionCard[] {
  const cards: RegionCard[] = [];
  const re = /<a\b[^>]*\bhref="(\/pushkino\/[a-z0-9-]+\/[a-z0-9-]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  for (const match of html.matchAll(re)) {
    const path = regionPath(match[1] ?? "");
    if (!path) continue;
    const inner = match[2] ?? "";
    const title = htmlToText(inner.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/i)?.[1] ?? "");
    const stamp = normalizeStamp(inner.match(/datetime="([^"]+)"/i)?.[1]);
    if (!title || !stamp) continue;
    cards.push({ url: path.url, title, lead: "", at: stamp });
  }
  return cards;
}

function decodeJsPayload(script: string): string {
  return script
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    )
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "")
    .replace(/\\"/g, '"')
    .replace(/\\\//g, "/")
    .replace(/\\\\/g, "\\");
}

function parseRegionPayload(html: string): RegionCard[] {
  const byUrl = new Map<string, RegionCard>();
  for (const script of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    const raw = script[1] ?? "";
    if (!raw.includes("pushkino") || !raw.includes("lead")) continue;
    const decoded = decodeJsPayload(raw);
    for (const match of decoded.matchAll(/"slug"\s*:\s*"([a-z0-9-]+)"/g)) {
      const start = match.index ?? 0;
      const nextSlug = decoded.indexOf('"slug"', start + 8);
      const end = nextSlug > start ? Math.min(nextSlug, start + 1400) : start + 1400;
      const window = decoded.slice(start, end);
      const path = regionPath(
        window.match(/"url"\s*:\s*"(\/pushkino\/[a-z0-9-]+\/[a-z0-9-]+)"/)?.[1] ?? "",
      );
      if (!path) continue;
      const title = firstJsonString(window, "title", 15);
      const lead = firstJsonString(window, "lead", 20);
      const stamp = normalizeStamp(window.match(/"pub_date"\s*:\s*"([^"]+)"/)?.[1]);
      if (!title || !stamp) continue;
      const prev = byUrl.get(path.url);
      if (!prev || lead.length > prev.lead.length)
        byUrl.set(path.url, { url: path.url, title, lead, at: stamp });
    }
  }
  return [...byUrl.values()];
}

export function parseRegionsPage(html: string): ParsedPost[] {
  const byUrl = new Map<string, RegionCard>();
  for (const card of parseRegionPayload(html)) byUrl.set(card.url, card);
  for (const card of parseRegionAnchors(html)) {
    const prev = byUrl.get(card.url);
    if (!prev) {
      byUrl.set(card.url, card);
      continue;
    }
    // Заголовок с карточки надёжнее: он лежит в том же <a>, что и ссылка.
    byUrl.set(card.url, {
      url: card.url,
      title: card.title,
      lead: prev.lead,
      at: card.at || prev.at,
    });
  }
  return [...byUrl.values()]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, 40)
    .map((card) => ({
      id: `regions:${card.url}`,
      at: card.at,
      url: card.url,
      text: [card.title, card.lead].filter(Boolean).join("\n\n"),
    }));
}
