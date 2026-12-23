import { createPersistentStore, globalSlot } from "./disk.ts";
import type { Kv } from "./kv.ts";
import { sharedKv } from "./redis-client.ts";

const RESULTS_KEY = "krasno:llm:results";

export const HIDE_REASONS = [
  "illegal",
  "insults",
  "unverified_accusation",
  "other_town",
  "spam",
] as const;

export type HideReason = (typeof HIDE_REASONS)[number];

export const CATEGORIES = ["news", "жкх", "транспорт", "афиша", "объявления", "other"] as const;

export type LlmCategory = (typeof CATEGORIES)[number];

export type StoredItem = {
  id: string;
  savedAt: number;
  headline: string | null;
  lead: string | null;
  /** Полный пересказ. Пусто — на странице исходный текст. */
  body: string | null;
  category: LlmCategory | null;
  verdict: "publish" | "hide";
  reason: HideReason | null;
  fallback: "ok" | "invalid" | "invented";
  /** Нет поля в старых записях — при чтении это 0, и охрана сверяет пересказ заново. */
  guardVersion: number;
  /** Длина исходника, с которого сделан пересказ. 0 у старых записей. */
  sourceChars: number;
  /** Сколько раз этот материал уже не удалось разобрать. 0 у старых записей. */
  attempts: number;
  lastError: string | null;
  /** keep — проверка пройдена, discard — дальше не идёт. Нет поля у старых записей. */
  triage?: "keep" | "discard" | null;
};

export type StoredCluster = {
  clusterId: string;
  sameStory: boolean;
  savedAt: number;
};

export type LlmSnapshot = {
  items: Record<string, StoredItem>;
  clusters: Record<string, StoredCluster>;
  /** Последняя причина сбоя запроса. Без ключа и без текста новости. */
  lastError?: string | null;
};

export type ResultsStore = {
  read(now: number): LlmSnapshot | Promise<LlmSnapshot>;
  write(snapshot: LlmSnapshot): void | Promise<void>;
};

export type SyncResultsStore = {
  read(now: number): LlmSnapshot;
  write(snapshot: LlmSnapshot): void;
};

export const RESULT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function emptySnapshot(): LlmSnapshot {
  return { items: {}, clusters: {}, lastError: null };
}

function isReason(value: unknown): value is HideReason {
  return typeof value === "string" && (HIDE_REASONS as readonly string[]).includes(value);
}

function isCategory(value: unknown): value is LlmCategory {
  return typeof value === "string" && (CATEGORIES as readonly string[]).includes(value);
}

function parseItem(value: unknown): StoredItem | null {
  if (!value || typeof value !== "object") return null;
  const body = value as Partial<StoredItem>;
  if (typeof body.id !== "string" || !body.id) return null;
  if (typeof body.savedAt !== "number") return null;
  if (body.verdict !== "publish" && body.verdict !== "hide") return null;
  if (body.fallback !== "ok" && body.fallback !== "invalid" && body.fallback !== "invented") {
    return null;
  }
  return {
    id: body.id,
    savedAt: body.savedAt,
    headline: typeof body.headline === "string" ? body.headline : null,
    lead: typeof body.lead === "string" ? body.lead : null,
    body: typeof body.body === "string" && body.body.trim() ? body.body : null,
    category: isCategory(body.category) ? body.category : null,
    verdict: body.verdict,
    reason: isReason(body.reason) ? body.reason : null,
    fallback: body.fallback,
    guardVersion:
      typeof body.guardVersion === "number" && body.guardVersion >= 0 ? body.guardVersion : 0,
    sourceChars:
      typeof body.sourceChars === "number" && body.sourceChars > 0 ? Math.floor(body.sourceChars) : 0,
    attempts:
      typeof body.attempts === "number" && body.attempts > 0 ? Math.floor(body.attempts) : 0,
    lastError: typeof body.lastError === "string" && body.lastError.trim() ? body.lastError : null,
    triage: body.triage === "keep" || body.triage === "discard" ? body.triage : null,
  };
}

function parseSnapshot(value: unknown): LlmSnapshot | null {
  if (!value || typeof value !== "object") return null;
  const body = value as { items?: unknown; clusters?: unknown };
  const items: Record<string, StoredItem> = {};
  const clusters: Record<string, StoredCluster> = {};
  if (body.items && typeof body.items === "object") {
    for (const entry of Object.values(body.items)) {
      const item = parseItem(entry);
      if (item) items[item.id] = item;
    }
  }
  if (body.clusters && typeof body.clusters === "object") {
    for (const entry of Object.values(body.clusters as Record<string, unknown>)) {
      if (!entry || typeof entry !== "object") continue;
      const cluster = entry as Partial<StoredCluster>;
      if (typeof cluster.clusterId !== "string" || typeof cluster.sameStory !== "boolean") continue;
      if (typeof cluster.savedAt !== "number") continue;
      clusters[cluster.clusterId] = {
        clusterId: cluster.clusterId,
        sameStory: cluster.sameStory,
        savedAt: cluster.savedAt,
      };
    }
  }
  const rawError = (value as { lastError?: unknown }).lastError;
  return {
    items,
    clusters,
    lastError: typeof rawError === "string" && rawError.trim() ? rawError : null,
  };
}

function fresh(snapshot: LlmSnapshot, now: number, ttlMs: number): LlmSnapshot {
  const items: Record<string, StoredItem> = {};
  const clusters: Record<string, StoredCluster> = {};
  for (const item of Object.values(snapshot.items)) {
    if (now - item.savedAt <= ttlMs) items[item.id] = item;
  }
  for (const cluster of Object.values(snapshot.clusters)) {
    if (now - cluster.savedAt <= ttlMs) clusters[cluster.clusterId] = cluster;
  }
  return { items, clusters, lastError: snapshot.lastError ?? null };
}

export function createMemoryResults(initial?: LlmSnapshot, ttlMs = RESULT_TTL_MS): SyncResultsStore {
  let state = initial ?? emptySnapshot();
  return {
    read(now) {
      return fresh(state, now, ttlMs);
    },
    write(snapshot) {
      state = {
        items: { ...snapshot.items },
        clusters: { ...snapshot.clusters },
        lastError: snapshot.lastError ?? null,
      };
    },
  };
}

export function createResultsStore(file?: string, ttlMs = RESULT_TTL_MS): SyncResultsStore {
  const disk = createPersistentStore({
    name: "llm-results.json",
    file,
    fallback: emptySnapshot(),
    parse: parseSnapshot,
  });
  return {
    read(now) {
      return fresh(disk.read(), now, ttlMs);
    },
    write(snapshot) {
      disk.write(snapshot);
    },
  };
}

export function createRedisResults(kv: Kv, ttlMs = RESULT_TTL_MS): ResultsStore {
  return {
    async read(now) {
      const raw = await kv.get(RESULTS_KEY);
      const parsed = raw ? parseSnapshot(parseJson(raw)) : null;
      return fresh(parsed ?? emptySnapshot(), now, ttlMs);
    },
    async write(snapshot) {
      await kv.set(RESULTS_KEY, JSON.stringify(snapshot));
    },
  };
}

/** Redis keeps edited posts across a redeploy. The file is the fallback and a local copy. */
export function createDurableResults(file?: string, ttlMs = RESULT_TTL_MS): ResultsStore {
  const disk = createResultsStore(file, ttlMs);
  return {
    async read(now) {
      const kv = await sharedKv();
      if (!kv) return disk.read(now);
      try {
        const raw = await kv.get(RESULTS_KEY);
        if (raw) {
          const parsed = parseSnapshot(parseJson(raw));
          if (parsed) return fresh(parsed, now, ttlMs);
        }
        const seeded = await Promise.resolve(disk.read(now));
        if (Object.keys(seeded.items).length || Object.keys(seeded.clusters).length) {
          await kv.set(RESULTS_KEY, JSON.stringify(seeded));
        }
        return seeded;
      } catch {
        return disk.read(now);
      }
    },
    async write(snapshot) {
      await Promise.resolve(disk.write(snapshot));
      const kv = await sharedKv();
      if (!kv) return;
      try {
        await kv.set(RESULTS_KEY, JSON.stringify(snapshot));
      } catch {
        // The file copy is already written.
      }
    },
  };
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

const RESULTS_SINGLETON = Symbol.for("krasno.llm.resultsStore");

export function resultsStore(): ResultsStore {
  return globalSlot(RESULTS_SINGLETON, () => createDurableResults());
}
