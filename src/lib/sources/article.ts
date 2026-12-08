/**
 * Текст и картинка страницы новости. Картинку берём только из разметки
 * источника (og:image или фото в статье). Ничего не рисуем и не генерируем.
 */
import { htmlToText } from "./html.ts";

export const ARTICLE_TEXT_CAP = 20_000;

export type ArticleParse = {
  text: string;
  image: string | null;
};

const JUNK =
  /^(?:фото(?![\p{L}])|как вам материал|читайте также|поделиться|комментари|подписывайтесь|реклама(?![\p{L}])|материалы по теме|ещё по теме|еще по теме)/iu;

function articleHtml(html: string): string {
  return html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1] ?? "";
}

function paragraphs(fragment: string): string[] {
  const found: string[] = [];
  for (const match of fragment.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)) {
    const text = htmlToText(match[1] ?? "");
    if (text.length < 40) continue;
    if (JUNK.test(text)) continue;
    if (/^\d+$/.test(text)) continue;
    found.push(text);
  }
  return found;
}

function heading(article: string, html: string): string {
  const h1 = article.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
  if (h1) return htmlToText(h1).replace(/\s*[|–—-]\s*(?:РИАМО|REGIONS\.RU|Пушкино)\s*$/i, "");
  const og =
    html.match(/<meta\b[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i)?.[1] ??
    html.match(/<meta\b[^>]*content=["']([^"']+)["'][^>]*property=["']og:title["']/i)?.[1];
  return og
    ? htmlToText(og).replace(/\s*[|–—-]\s*(?:РИАМО|REGIONS\.RU|Пушкино)\s*$/i, "")
    : "";
}

function absoluteHttp(value: string, base: string): string | null {
  try {
    const url = new URL(htmlToText(value), base);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.href;
  } catch {
    return null;
  }
}

function usableImage(url: string): boolean {
  if (/data:|logo|favicon|sprite|pixel|icon|avatar|banner-ad|counter\?/i.test(url)) return false;
  if (/\.svg(?:$|\?)/i.test(url)) return false;
  return true;
}

function largestFromSrcset(srcset: string | undefined, base: string): string | null {
  if (!srcset) return null;
  let best: { url: string; width: number } | null = null;
  for (const part of srcset.split(",")) {
    const bits = part.trim().split(/\s+/);
    const raw = bits[0];
    if (!raw) continue;
    const url = absoluteHttp(raw, base);
    if (!url || !usableImage(url)) continue;
    const width = Number(bits[1]?.replace(/[^\d]/g, "") || 0);
    if (!best || width >= best.width) best = { url, width };
  }
  return best?.url ?? null;
}

function imageFromTag(tag: string, base: string): string | null {
  const width = Number(tag.match(/\bwidth=["'](\d+)["']/i)?.[1] ?? 0);
  const height = Number(tag.match(/\bheight=["'](\d+)["']/i)?.[1] ?? 0);
  if ((width && width < 200) || (height && height < 200)) return null;
  const srcset = tag.match(/\bsrcset=["']([^"']+)["']/i)?.[1];
  const fromSet = largestFromSrcset(srcset, base);
  if (fromSet) return fromSet;
  const src = tag.match(/\b(?:src|data-src)=["']([^"']+)["']/i)?.[1];
  if (!src) return null;
  const url = absoluteHttp(src, base);
  return url && usableImage(url) ? url : null;
}

function metaContent(html: string, property: string): string | null {
  const patterns = [
    new RegExp(
      String.raw`<meta\b[^>]*property=["']${property}["'][^>]*content=["']([^"']+)["']`,
      "i",
    ),
    new RegExp(
      String.raw`<meta\b[^>]*content=["']([^"']+)["'][^>]*property=["']${property}["']`,
      "i",
    ),
  ];
  for (const pattern of patterns) {
    const value = html.match(pattern)?.[1];
    if (value) return value;
  }
  return null;
}

function originalImage(html: string, article: string, pageUrl: string): string | null {
  for (const tag of article.matchAll(/<img\b[^>]*>/gi)) {
    const url = imageFromTag(tag[0], pageUrl);
    if (url) return url;
  }
  const og = metaContent(html, "og:image");
  if (!og) return null;
  const url = absoluteHttp(og, pageUrl);
  return url && usableImage(url) ? url : null;
}

function capArticle(value: string): string {
  if (value.length <= ARTICLE_TEXT_CAP) return value;
  const slice = value.slice(0, ARTICLE_TEXT_CAP);
  const end = Math.max(
    slice.lastIndexOf(". "),
    slice.lastIndexOf("! "),
    slice.lastIndexOf("? "),
    slice.lastIndexOf(".\n"),
  );
  if (end > ARTICLE_TEXT_CAP * 0.6) return slice.slice(0, end + 1).trim();
  return slice.trim();
}

/** Основной текст статьи и её собственная картинка. Пустая вёрстка — null. */
export function parseArticlePage(html: string, pageUrl: string): ArticleParse | null {
  const article = articleHtml(html);
  if (!article) return null;
  const body = paragraphs(article);
  if (!body.length) return null;
  const title = heading(article, html);
  const joined = body.join("\n\n");
  const withTitle =
    title && !joined.toLowerCase().startsWith(title.slice(0, 40).toLowerCase())
      ? `${title}\n\n${joined}`
      : joined;
  const text = capArticle(withTitle);
  if (text.replace(/\s/g, "").length < 80) return null;
  return { text, image: originalImage(html, article, pageUrl) };
}

export type ArticleSection = "pushkino" | "foreign";

function pathnameOf(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

/** Рубрика «спецоперация» в адресе — чужой Красноармейск, даже если в лиде только название. */
export function isForeignArticleUrl(url: string): boolean {
  return /\/spetsoperatsija\//i.test(pathnameOf(url));
}

/** Раздел или путь Пушкино: regions.ru/pushkino/… и такой же фрагмент в адресе статьи. */
export function isPushkinoArticleUrl(url: string): boolean {
  return /\/pushkino\//i.test(pathnameOf(url));
}

const FOREIGN_TAG = /\/tag\/(?:dnr|donbass|denis-pushilin|pushilin|spetsoperatsija|svo)\//i;
const PUSHKINO_TAG = /\/tag\/(?:pushkino|pushkinskij[\w-]*|pushkinskiy[\w-]*)\//i;

function unescapeMarks(html: string): string {
  return html.replace(/\\"/g, '"');
}

/**
 * Рубрика, тег или путь статьи. Тело новости не смотрим: слово «Пушкино»
 * в тексте ещё не значит, что материал из пушкинской ленты.
 */
export function articleSection(html: string, pageUrl: string): ArticleSection | undefined {
  const marked = unescapeMarks(html);
  const foreignCrumb = /"@type"\s*:\s*"ListItem"[\s\S]{0,240}?"name"\s*:\s*"Спецоперация"/i.test(marked);
  if (isForeignArticleUrl(pageUrl) || FOREIGN_TAG.test(html) || foreignCrumb) return "foreign";
  const pushkinoCrumb =
    /"@type"\s*:\s*"ListItem"[\s\S]{0,240}?"name"\s*:\s*"Пушкино"/i.test(marked) ||
    /"@type"\s*:\s*"ListItem"[\s\S]{0,240}?"name"\s*:\s*"Пушкинский(?:\s+городской)?\s+округ"/i.test(marked);
  if (isPushkinoArticleUrl(pageUrl) || PUSHKINO_TAG.test(html) || pushkinoCrumb) return "pushkino";
  return undefined;
}
