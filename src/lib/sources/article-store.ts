/**
 * Кэш полного текста статей. Redis, если есть REDIS_URL (ключи с префиксом
 * krasno:), иначе файл. Сводка и так живёт 20 минут, успешный текст держим сутки,
 * чтобы не скачивать одну и ту же страницу каждый обход.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { cacheFile } from "../llm/disk.ts";
import type { Kv } from "../llm/kv.ts";

export const ARTICLE_KEY_PREFIX = "krasno:article:";

export type ArticleBody = {
  text: string;
  image: string | null;
  fetchedAt: number;
  /** Рубрика/тег/путь страницы: Пушкино поднимает областную ленту, foreign — чужой город. */
  section?: "pushkino" | "foreign";
};

export type ArticleStore = {
  get(url: string): Promise<ArticleBody | null>;
  set(url: string, body: ArticleBody, ttlMs: number): Promise<void>;
};

type FileRow = ArticleBody & { expiresAt: number };

function isBody(value: unknown): value is ArticleBody {
  if (!value || typeof value !== "object") return false;
  const row = value as ArticleBody;
  return typeof row.text === "string" && (row.image === null || typeof row.image === "string");
}

export function articleKey(url: string): string {
  return `${ARTICLE_KEY_PREFIX}${url}`;
}

export function kvArticleStore(kv: Kv): ArticleStore {
  return {
    async get(url) {
      const raw = await kv.get(articleKey(url));
      if (!raw) return null;
      try {
        const parsed = JSON.parse(raw) as unknown;
        return isBody(parsed) ? parsed : null;
      } catch {
        return null;
      }
    },
    async set(url, body, ttlMs) {
      await kv.set(articleKey(url), JSON.stringify(body), { px: ttlMs });
    },
  };
}

function readRows(file: string, now: number): Record<string, FileRow> {
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const rows: Record<string, FileRow> = {};
    for (const [url, value] of Object.entries(parsed)) {
      if (!value || typeof value !== "object") continue;
      const row = value as FileRow;
      if (!isBody(row) || typeof row.expiresAt !== "number" || row.expiresAt <= now) continue;
      rows[url] = row;
    }
    return rows;
  } catch {
    return {};
  }
}

export function fileArticleStore(file: string, now = Date.now): ArticleStore {
  return {
    async get(url) {
      const row = readRows(file, now())[url];
      if (!row) return null;
      const section = row.section === "pushkino" || row.section === "foreign" ? row.section : undefined;
      return { text: row.text, image: row.image, fetchedAt: row.fetchedAt, section };
    },
    async set(url, body, ttlMs) {
      const clock = now();
      const rows = readRows(file, clock);
      rows[url] = { ...body, expiresAt: clock + ttlMs };
      try {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, JSON.stringify(rows));
      } catch {
        // Каталог только для чтения. Этот обход обойдётся без файла.
      }
    },
  };
}

/** Redis с префиксом krasno:, если он доступен. Иначе файл в каталоге кэша. */
export async function openArticleStore(): Promise<ArticleStore> {
  try {
    const { sharedKv } = await import("../llm/redis-client.ts");
    const kv = await sharedKv();
    if (kv) return kvArticleStore(kv);
  } catch {
    // Пакета нет или Redis не ответил — остаётся файл.
  }
  return fileArticleStore(cacheFile("articles.json"));
}
