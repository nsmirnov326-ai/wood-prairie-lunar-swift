import { parseTelegram, type FeedBatch, type RawPost, type SourceScope } from "../city-feed.ts";
import { parseRegionsPage, parseRiamoPage, type ParsedPost } from "./html.ts";
import { loadVkWall } from "./vk.ts";

export type LoadableSource = {
  source: string;
  title: string;
  scope: SourceScope;
  pages: number;
  type: "telegram" | "html" | "vk";
  adapter: string;
  url?: string;
  domain?: string;
};

/** Не больше двух страниц на источник: так просили для вежливого обхода. */
export const PAGE_CAP = 2;

export const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

const BLOCKED = /adm-pushkino\.ru|vk\.com|vk\.ru|\bm\.vk\.com/i;

export function isBlockedFetchUrl(url: string): boolean {
  return BLOCKED.test(url);
}

let telegramNetworkNoted = false;

function noteTelegramNetwork(error: unknown) {
  if (telegramNetworkNoted) return;
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (!/fetch|network|timeout|timed out|ETIMEDOUT|ENETUNREACH|ECONNREFUSED|EAI_AGAIN|abort|unreachable/i.test(message)) {
    return;
  }
  telegramNetworkNoted = true;
  console.error(
    "[sources] Превью Telegram не открылось. На RelaxDev добавьте переменную TG_OPTION=1 — это сеть IPv6, без неё серверы платформы не достучатся до Telegram. Если страница канала всё равно пустая, возьмите адрес прокси: вкладка «Переменные» → «Webhook / Proxy» → «Получить адрес прокси», и запишите его в RELAXDEV_PROXY_URL.",
  );
}

async function fetchText(url: string, fetchImpl: typeof fetch): Promise<string> {
  if (isBlockedFetchUrl(url)) throw new Error("этот адрес не запрашиваем");
  const response = await fetchImpl(url, {
    headers: {
      "user-agent": USER_AGENT,
      accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "accept-language": "ru-RU,ru;q=0.9,en;q=0.8",
    },
    signal: AbortSignal.timeout(12_000),
  });
  if (isBlockedFetchUrl(response.url)) throw new Error("этот адрес не запрашиваем");
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

function asPosts(parsed: ParsedPost[], source: LoadableSource): RawPost[] {
  return parsed.map((post) => ({
    ...post,
    source: source.source,
    sourceTitle: source.title,
  }));
}

async function pullTelegram(source: LoadableSource, fetchImpl: typeof fetch): Promise<FeedBatch> {
  const chunks: string[] = [];
  let before = "";
  const pages = Math.min(Math.max(source.pages, 1), PAGE_CAP);
  try {
    for (let page = 0; page < pages; page++) {
      const url = `https://t.me/s/${source.source}` + (before ? `?before=${before}` : "");
      const html = await fetchText(url, fetchImpl);
      if (!html.includes("tgme_widget_message")) break;
      chunks.push(html);
      const ids = [...html.matchAll(/data-post="[^"]+\/(\d+)"/g)].map((match) => Number(match[1]));
      if (!ids.length) break;
      const next = String(Math.min(...ids));
      if (next === before) break;
      before = next;
    }
  } catch (error) {
    if (!chunks.length) {
      noteTelegramNetwork(error);
      return {
        source: source.source,
        title: source.title,
        scope: source.scope,
        error: error instanceof Error ? error.message : "сеть",
      };
    }
  }
  if (!chunks.length) {
    return {
      source: source.source,
      title: source.title,
      scope: source.scope,
      error: "пустой ответ",
    };
  }
  return {
    source: source.source,
    title: source.title,
    scope: source.scope,
    posts: parseTelegram(chunks.join("\n"), source.source, source.title),
  };
}

async function pullHtml(source: LoadableSource, fetchImpl: typeof fetch): Promise<FeedBatch> {
  if (!source.url) {
    return {
      source: source.source,
      title: source.title,
      scope: source.scope,
      error: "нет адреса",
    };
  }
  const html = await fetchText(source.url, fetchImpl);
  const parsed =
    source.adapter === "riamo"
      ? parseRiamoPage(html)
      : source.adapter === "regions"
        ? parseRegionsPage(html)
        : null;
  if (!parsed) {
    return {
      source: source.source,
      title: source.title,
      scope: source.scope,
      error: "неизвестный адаптер",
    };
  }
  return {
    source: source.source,
    title: source.title,
    scope: source.scope,
    posts: asPosts(parsed, source),
  };
}

export async function loadSource(
  source: LoadableSource,
  fetchImpl: typeof fetch = fetch,
): Promise<FeedBatch> {
  try {
    if (source.type === "html") return await pullHtml(source, fetchImpl);
    if (source.type === "vk") return await loadVkWall(source, fetchImpl);
    return await pullTelegram(source, fetchImpl);
  } catch (error) {
    return {
      source: source.source,
      title: source.title,
      scope: source.scope,
      error: error instanceof Error ? error.message : "сеть",
    };
  }
}

export async function loadSources(
  sources: LoadableSource[],
  fetchImpl: typeof fetch = fetch,
): Promise<FeedBatch[]> {
  return Promise.all(sources.map((source) => loadSource(source, fetchImpl)));
}
