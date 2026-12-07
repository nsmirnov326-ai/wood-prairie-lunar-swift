import { createPersistentStore } from "./disk.ts";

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
  category: LlmCategory | null;
  verdict: "publish" | "hide";
  reason: HideReason | null;
  fallback: "ok" | "invalid" | "invented";
};

export type StoredCluster = {
  clusterId: string;
  sameStory: boolean;
  savedAt: number;
};

export type LlmSnapshot = {
  items: Record<string, StoredItem>;
  clusters: Record<string, StoredCluster>;
};

export type ResultsStore = {
  read(now: number): LlmSnapshot;
  write(snapshot: LlmSnapshot): void;
};

export const RESULT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function emptySnapshot(): LlmSnapshot {
  return { items: {}, clusters: {} };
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
    category: isCategory(body.category) ? body.category : null,
    verdict: body.verdict,
    reason: isReason(body.reason) ? body.reason : null,
    fallback: body.fallback,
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
  return { items, clusters };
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
  return { items, clusters };
}

export function createMemoryResults(initial?: LlmSnapshot, ttlMs = RESULT_TTL_MS): ResultsStore {
  let state = initial ?? emptySnapshot();
  return {
    read(now) {
      return fresh(state, now, ttlMs);
    },
    write(snapshot) {
      state = {
        items: { ...snapshot.items },
        clusters: { ...snapshot.clusters },
      };
    },
  };
}

export function createResultsStore(file?: string, ttlMs = RESULT_TTL_MS): ResultsStore {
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

let singleton: ResultsStore | null = null;

export function resultsStore(): ResultsStore {
  if (!singleton) singleton = createResultsStore();
  return singleton;
}
