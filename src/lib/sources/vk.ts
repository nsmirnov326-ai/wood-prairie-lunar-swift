import type { FeedBatch, RawPost, SourceScope } from "../city-feed.ts";
import { readEnv } from "../env.server.ts";
import { REWRITE_FRESH_MS } from "../llm/freshness.ts";

export const VK_API_VERSION = "5.199";
export const VK_WALL_COUNT = 20;
export const VK_API_ORIGIN = "https://api.vk.com/method/wall.get";

export type VkLoadableSource = {
  source: string;
  title: string;
  scope: SourceScope;
  domain?: string;
  url?: string;
};

type VkPhotoSize = {
  url?: unknown;
  src?: unknown;
  width?: unknown;
  height?: unknown;
};

type VkAttachment = {
  type?: unknown;
  photo?: { sizes?: unknown };
};

type VkWallPost = {
  id?: unknown;
  owner_id?: unknown;
  from_id?: unknown;
  date?: unknown;
  text?: unknown;
  marked_as_ads?: unknown;
  attachments?: unknown;
  copy_history?: unknown;
};

type VkWallResponse = {
  error?: { error_code?: unknown; error_msg?: unknown };
  response?: { items?: unknown };
};

export function vkServiceToken(source: NodeJS.ProcessEnv = process.env): string | undefined {
  return readEnv("VK_SERVICE_TOKEN", source);
}

export function vkDomainOf(source: VkLoadableSource): string {
  const domain = (source.domain ?? source.source).trim();
  return domain;
}

export function vkWallRequestUrl(domain: string): string {
  const params = new URLSearchParams({
    domain,
    count: String(VK_WALL_COUNT),
    filter: "owner",
    v: VK_API_VERSION,
  });
  return `${VK_API_ORIGIN}?${params.toString()}`;
}

export function vkPostId(domain: string, postId: number): string {
  return `vk:${domain}/${postId}`;
}

export function vkPostUrl(ownerId: number, postId: number): string {
  return `https://vk.com/wall${ownerId}_${postId}`;
}

function asInt(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "string" && /^-?\d+$/.test(value.trim())) return Number(value.trim());
  return null;
}

function photoUrl(size: VkPhotoSize): string | null {
  const raw = typeof size.url === "string" ? size.url : typeof size.src === "string" ? size.src : "";
  return /^https?:\/\//i.test(raw) ? raw : null;
}

function bestPhotoFromAttachments(attachments: unknown): string | null {
  if (!Array.isArray(attachments)) return null;
  let bestUrl: string | null = null;
  let bestArea = -1;
  for (const entry of attachments) {
    if (!entry || typeof entry !== "object") continue;
    const attachment = entry as VkAttachment;
    if (attachment.type !== "photo") continue;
    const sizes = attachment.photo?.sizes;
    if (!Array.isArray(sizes)) continue;
    for (const size of sizes) {
      if (!size || typeof size !== "object") continue;
      const photo = size as VkPhotoSize;
      const url = photoUrl(photo);
      if (!url) continue;
      const width = asInt(photo.width) ?? 0;
      const height = asInt(photo.height) ?? 0;
      const area = Math.max(0, width) * Math.max(0, height);
      if (area > bestArea) {
        bestArea = area;
        bestUrl = url;
      }
    }
  }
  return bestUrl;
}

function postText(post: VkWallPost): string {
  return typeof post.text === "string" ? post.text.replace(/\u00a0/g, " ").trim() : "";
}

function isAd(post: VkWallPost): boolean {
  return post.marked_as_ads === 1 || post.marked_as_ads === true || post.marked_as_ads === "1";
}

function isPureRepost(post: VkWallPost): boolean {
  return Array.isArray(post.copy_history) && post.copy_history.length > 0 && !postText(post);
}

/** Разбор ответа wall.get: реклама, пустой текст и чужие репосты без своей подписи не берём. */
export function parseVkWall(
  payload: unknown,
  source: { source: string; title: string; domain: string },
): RawPost[] {
  if (!payload || typeof payload !== "object") return [];
  const body = payload as VkWallResponse;
  const items = body.response?.items;
  if (!Array.isArray(items)) return [];
  const posts: RawPost[] = [];
  for (const entry of items) {
    if (!entry || typeof entry !== "object") continue;
    const post = entry as VkWallPost;
    if (isAd(post) || isPureRepost(post)) continue;
    const text = postText(post);
    if (!text) continue;
    const id = asInt(post.id);
    const ownerId = asInt(post.owner_id) ?? asInt(post.from_id);
    const date = asInt(post.date);
    if (id == null || ownerId == null || date == null || date <= 0) continue;
    const image =
      bestPhotoFromAttachments(post.attachments) ??
      (Array.isArray(post.copy_history)
        ? bestPhotoFromAttachments((post.copy_history[0] as VkWallPost | undefined)?.attachments)
        : null);
    posts.push({
      id: vkPostId(source.domain, id),
      at: new Date(date * 1000).toISOString(),
      text,
      url: vkPostUrl(ownerId, id),
      source: source.source,
      sourceTitle: source.title,
      image,
    });
  }
  return posts;
}

export function vkApiErrorMessage(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const error = (payload as VkWallResponse).error;
  if (!error || typeof error !== "object") return null;
  const code = asInt(error.error_code);
  const msg = typeof error.error_msg === "string" ? error.error_msg.replace(/\s+/g, " ").trim() : "";
  if (code === 5 || code === 27 || code === 28) return "VK отклонил ключ доступа";
  if (code === 6 || code === 9 || code === 29) return "VK временно ограничил частоту запросов";
  if (code === 15 || code === 18 || code === 30 || code === 203) return "Сообщество VK закрыто или недоступно";
  if (code === 100) return "VK не принял запрос стены сообщества";
  if (msg && /^[А-Яа-яЁё]/.test(msg)) return msg.slice(0, 180);
  return "VK вернул ошибку стены сообщества";
}

function networkError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (/timeout|timed out|aborted|AbortError/i.test(message)) return "Источник не ответил вовремя";
  return "Нет связи с источником";
}

/**
 * Стена сообщества через официальный wall.get.
 * Без ключа источник пропускается, остальные ленты не трогаем.
 * Посты старше суток не отдаём: иначе первая выгрузка стены забьёт очередь DeepSeek
 * через first_seen, даже если published_at уже старый.
 */
export async function loadVkWall(
  source: VkLoadableSource,
  fetchImpl: typeof fetch = fetch,
  options: { token?: string | null; now?: number } = {},
): Promise<FeedBatch> {
  const domain = vkDomainOf(source);
  const token = options.token === undefined ? vkServiceToken() : options.token?.trim() || undefined;
  if (!domain) {
    return { source: source.source, title: source.title, scope: source.scope, error: "У источника не указан адрес" };
  }
  if (!token) {
    return {
      source: source.source,
      title: source.title,
      scope: source.scope,
      error: "Ключ VK не задан",
    };
  }
  try {
    const response = await fetchImpl(vkWallRequestUrl(domain), {
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/json",
      },
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) {
      return {
        source: source.source,
        title: source.title,
        scope: source.scope,
        error: `HTTP ${response.status}`,
      };
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      return {
        source: source.source,
        title: source.title,
        scope: source.scope,
        error: "пустой ответ",
      };
    }
    const apiError = vkApiErrorMessage(payload);
    if (apiError) {
      return { source: source.source, title: source.title, scope: source.scope, error: apiError };
    }
    const now = options.now ?? Date.now();
    const posts = parseVkWall(payload, { source: source.source, title: source.title, domain }).filter(
      (post) => now - Date.parse(post.at) < REWRITE_FRESH_MS,
    );
    return { source: source.source, title: source.title, scope: source.scope, posts };
  } catch (error) {
    return {
      source: source.source,
      title: source.title,
      scope: source.scope,
      error: networkError(error),
    };
  }
}
