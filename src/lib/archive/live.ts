import { extractSlugHash, md5Hex8 } from "./slug.ts";
import type { CityDigest } from "../city-feed.ts";
import { peekCachedDigest } from "../city-feed.server.ts";
import { readLlmSnapshot } from "../llm/run.ts";
import { expandSnippet } from "../sources/enrich.ts";
import { isBlockedFetchUrl } from "../sources/load.server.ts";
import { cardsFromRows, rowFromCityItem, type ArchiveCard } from "./map.ts";

function stories(digest: CityDigest) {
  return digest.catalog?.length ? digest.catalog : digest.items;
}

function sourceOf(url: string): string {
  if (/riamo\.ru/i.test(url)) return "riamo";
  if (/regions\.ru/i.test(url)) return "regions";
  return "";
}

/** Короткий анонс РИАМО или REGIONS дочитываем со страницы. VK и adm-pushkino не трогаем. */
export async function expandArchiveCard(card: ArchiveCard): Promise<ArchiveCard> {
  if (card.rewritten || card.text.length >= 700) return card;
  const source = sourceOf(card.sourceUrl);
  if (!source || isBlockedFetchUrl(card.sourceUrl)) return card;
  try {
    const post = await expandSnippet({
      id: card.id,
      at: card.at ?? new Date().toISOString(),
      text: card.text,
      url: card.sourceUrl,
      source,
      sourceTitle: card.sourceTitle,
    });
    if (post.text.length <= card.text.length) return card;
    return { ...card, text: post.text, image: card.image ?? post.image ?? null };
  } catch {
    return card;
  }
}

/** Страница материала без Postgres: та же карточка из кэша ленты. */
export async function articleFromCache(id: string): Promise<ArchiveCard | null> {
  if (!id) return null;
  const digest = peekCachedDigest();
  if (!digest) return null;
  const hash = extractSlugHash(id);
  const item = stories(digest).find((row) => row.id === id || (hash !== null && md5Hex8(row.id) === hash));
  if (!item) return null;
  const now = Date.now();
  const snapshot = await readLlmSnapshot(now);
  const card = cardsFromRows([rowFromCityItem(item)], snapshot, now)[0];
  if (!card) return null;
  return expandArchiveCard(card);
}
