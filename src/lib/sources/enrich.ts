/**
 * Полный текст РИАМО и REGIONS для постов, которые уже проходят в сводку,
 * и для голого «Красноармейск» с районной или областной ленты. На областной
 * ленте полный текст нужен, чтобы прочитать рубрику: Пушкино поднимает
 * материал до районного правила, спецоперация и тег ДНР его снимают.
 * Чужие адреса (adm-pushkino.ru, VK, чаты) не трогаем. За один обход —
 * несколько страниц, с таймаутом и тем же user-agent, что у лент.
 * Двадцатиминутный кэш сводки по-прежнему решает, как часто ленты открываются.
 *
 * Длинный текст идёт в геокодер, дедуп и редактуру целиком.
 * Короткий анонс, который ещё не дочитали при обходе, страница материала
 * дочитывает отдельно — снова только РИАМО и REGIONS.
 */
import type { FeedBatch, RawPost } from "../city-feed.ts";
import { keepPost } from "../city-feed.ts";
import { bareTownMention } from "../geo/match.ts";
import { articleSection, isForeignArticleUrl, parseArticlePage } from "./article.ts";
import { openArticleStore, type ArticleBody, type ArticleStore } from "./article-store.ts";
import { isBlockedFetchUrl, USER_AGENT } from "./load.server.ts";

export const ARTICLE_FETCH_CAP = 4;
export const ARTICLE_TTL_MS = 24 * 60 * 60 * 1000;
const ARTICLE_TIMEOUT_MS = 8_000;

const ARTICLE_SOURCE = new Set(["riamo", "regions"]);

export function isFullArticleUrl(source: string, url: string): boolean {
  if (source === "riamo") return /^https:\/\/riamo\.ru\/news\/[^/?#]+\/[^/?#]+\/?$/i.test(url);
  if (source === "regions")
    return /^https:\/\/regions\.ru\/pushkino\/[a-z0-9-]+\/[a-z0-9-]+\/?$/i.test(url);
  return false;
}

function applyBody(post: RawPost, body: ArticleBody): RawPost {
  const text = body.text.length > post.text.length ? body.text : post.text;
  const own = post.image && /^https?:\/\//i.test(post.image) ? post.image : null;
  const section = body.section === "pushkino" || body.section === "foreign" ? body.section : post.section;
  return { ...post, text, image: own ?? body.image, section };
}

function shouldFetch(post: RawPost, batch: FeedBatch): boolean {
  if (!isFullArticleUrl(batch.source, post.url)) return false;
  if (isBlockedFetchUrl(post.url) || isForeignArticleUrl(post.url)) return false;
  if (keepPost(post, batch.scope)) return true;
  return (batch.scope === "region" || batch.scope === "federal") && bareTownMention(post.text);
}

async function fetchArticle(
  url: string,
  fetchImpl: typeof fetch,
  now: number,
): Promise<ArticleBody | null> {
  if (isBlockedFetchUrl(url)) return null;
  try {
    const response = await fetchImpl(url, {
      headers: {
        "user-agent": USER_AGENT,
        accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "accept-language": "ru-RU,ru;q=0.9,en;q=0.8",
      },
      signal: AbortSignal.timeout(ARTICLE_TIMEOUT_MS),
    });
    if (isBlockedFetchUrl(response.url)) return null;
    if (!response.ok) return null;
    const html = await response.text();
    const pageUrl = response.url || url;
    const parsed = parseArticlePage(html, pageUrl);
    if (!parsed) return null;
    return { text: parsed.text, image: parsed.image, fetchedAt: now, section: articleSection(html, pageUrl) };
  } catch {
    return null;
  }
}

type Slot = { batch: number; index: number; post: RawPost };

export async function enrichHtmlArticles(
  batches: FeedBatch[],
  options: {
    fetchImpl?: typeof fetch;
    store?: ArticleStore;
    maxFetches?: number;
    now?: number;
  } = {},
): Promise<FeedBatch[]> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const store = options.store ?? (await openArticleStore());
  const maxFetches = options.maxFetches ?? ARTICLE_FETCH_CAP;
  const now = options.now ?? Date.now();
  const slots: Slot[] = [];
  batches.forEach((batch, batchIndex) => {
    if (!ARTICLE_SOURCE.has(batch.source)) return;
    (batch.posts ?? []).forEach((post, index) => {
      if (!shouldFetch(post, batch)) return;
      slots.push({ batch: batchIndex, index, post });
    });
  });
  const rank = (slot: Slot) => (keepPost(slot.post, batches[slot.batch]!.scope) ? 0 : 1);
  slots.sort(
    (a, b) =>
      rank(a) - rank(b) || Date.parse(b.post.at) - Date.parse(a.post.at) || a.post.id.localeCompare(b.post.id),
  );

  const next = batches.map((batch) => ({ ...batch, posts: batch.posts ? [...batch.posts] : undefined }));
  let fetches = 0;
  for (const slot of slots) {
    const cached = await store.get(slot.post.url);
    let body = cached;
    if (!body) {
      if (fetches >= maxFetches) continue;
      fetches += 1;
      body = await fetchArticle(slot.post.url, fetchImpl, now);
      if (body) await store.set(slot.post.url, body, ARTICLE_TTL_MS);
    }
    if (!body) continue;
    const posts = next[slot.batch]?.posts;
    if (!posts) continue;
    posts[slot.index] = applyBody(slot.post, body);
  }
  return next;
}

/** Один адрес статьи, если в ленте остался короткий анонс. Чужие адреса не открываем. */
export async function expandSnippet(
  post: RawPost,
  options: { fetchImpl?: typeof fetch; store?: ArticleStore; now?: number } = {},
): Promise<RawPost> {
  if (!ARTICLE_SOURCE.has(post.source) || !isFullArticleUrl(post.source, post.url)) return post;
  if (isBlockedFetchUrl(post.url) || isForeignArticleUrl(post.url)) return post;
  if (post.text.length >= 700) return post;
  const fetchImpl = options.fetchImpl ?? fetch;
  const store = options.store ?? (await openArticleStore());
  const now = options.now ?? Date.now();
  let body = await store.get(post.url);
  if (!body || body.text.length <= post.text.length) {
    const fetched = await fetchArticle(post.url, fetchImpl, now);
    if (fetched) {
      body = fetched;
      await store.set(post.url, fetched, ARTICLE_TTL_MS);
    }
  }
  if (!body || body.text.length <= post.text.length) return post;
  return applyBody(post, body);
}
