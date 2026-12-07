import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { buildDigest, type CityDigest } from "./city-feed.ts";
import pipelineFile from "./data/pipeline.json" with { type: "json" };
import { pagesFromDigest, selectDigest, type PageBundle, type PageOrigin } from "./digest-view.ts";
import { createJsonSeenStore } from "./dedup/store.ts";
import type { DedupStats, SeenStore } from "./dedup/types.ts";
import { createDurableLock } from "./llm/lock.ts";
import { applyLlmEdits } from "./llm/merge.ts";
import { resultsStore } from "./llm/results.ts";
import { loadSources } from "./sources/load.server.ts";

export type SourceType = "telegram" | "html";

export type DigestSource = {
  source: string;
  title: string;
  cityOnly: boolean;
  pages: number;
  type: SourceType;
  adapter: string;
  url?: string;
};

type PipelineEntry = {
  handle: string;
  title: string;
  cityOnly: boolean;
  pages: number;
  type?: string;
  adapter?: string;
  url?: string;
};

type PipelineFile = { pipeline: PipelineEntry[] };

export function pipelineSources(file: PipelineFile = pipelineFile): DigestSource[] {
  return file.pipeline.map((entry) => ({
    source: entry.handle,
    title: entry.title,
    cityOnly: entry.cityOnly,
    pages: entry.pages,
    type: entry.type === "html" ? "html" : "telegram",
    adapter: entry.adapter ?? "telegram",
    url: entry.url,
  }));
}

const SOURCES = pipelineSources();

const TTL_MS = 20 * 60 * 1000;
const CACHE_FILE = join(process.cwd(), ".cache", "city-digest.json");

type Entry = { at: number; data: CityDigest; origin: Exclude<PageOrigin, "static"> };
type Loaded = { digest: CityDigest | null; origin: PageOrigin; raw: CityDigest | null };

let memory: Entry | null = null;
let flight: Promise<Loaded> | null = null;
let backoffUntil = 0;
let seen: SeenStore | null = null;
const crawlLock = createDurableLock("crawl");

function seenStore(): SeenStore {
  if (!seen) seen = createJsonSeenStore();
  return seen;
}

function isDigest(value: unknown): value is CityDigest {
  if (!value || typeof value !== "object") return false;
  const digest = value as CityDigest;
  return (
    Array.isArray(digest.sources) &&
    Array.isArray(digest.items) &&
    Array.isArray(digest.outages) &&
    Array.isArray(digest.afisha) &&
    Boolean(digest.slots?.water && digest.slots?.power && digest.slots?.road)
  );
}

function readDisk(): { at: number; data: CityDigest } | null {
  try {
    const parsed = JSON.parse(readFileSync(CACHE_FILE, "utf8")) as { at?: unknown; data?: unknown };
    if (typeof parsed.at !== "number" || !isDigest(parsed.data)) return null;
    if (!parsed.data.sources.some((source) => source.ok)) return null;
    return { at: parsed.at, data: parsed.data };
  } catch {
    return null;
  }
}

function writeDisk(entry: { at: number; data: CityDigest }) {
  try {
    mkdirSync(dirname(CACHE_FILE), { recursive: true });
    writeFileSync(CACHE_FILE, JSON.stringify(entry));
  } catch {
    // На Vercel каталог проекта только для чтения. Память процесса всё равно держит сводку.
  }
}

function remember(
  data: CityDigest,
  at: number,
  origin: Exclude<PageOrigin, "static">,
  persist: boolean,
) {
  memory = { at, data, origin };
  if (persist) writeDisk({ at, data });
}

const EMPTY_STATS: DedupStats = {
  before: 0,
  after: 0,
  clusters: 0,
  borderline: 0,
  stages: { exact: 0, fact: 0, fuzzy: 0 },
  outagesBefore: 0,
  outagesAfter: 0,
  afishaBefore: 0,
  afishaAfter: 0,
  examples: [],
  borderlineExamples: [],
};

function emptyDigest(now: number): CityDigest {
  const line = { state: "unknown" as const, line: "Источник не ответил" };
  return {
    updatedAt: new Date(now).toISOString(),
    dropped: 0,
    sources: [],
    items: [],
    slots: { water: line, power: line, road: line },
    events: [],
    outages: [],
    afisha: [],
    dedupStats: EMPTY_STATS,
  };
}

async function crawl(now: number): Promise<Loaded> {
  const previous = memory?.data ?? readDisk()?.data ?? null;
  try {
    const data = buildDigest(await loadSources(SOURCES), now, { seen: seenStore() });
    const picked = selectDigest(previous, data, false);
    if (picked.digest && picked.origin === "live") {
      remember(picked.digest, now, "live", true);
      backoffUntil = 0;
      return { digest: picked.digest, origin: "live", raw: data };
    }
    if (picked.digest) {
      remember(picked.digest, now, "cache", false);
      backoffUntil = now + TTL_MS;
      return { digest: picked.digest, origin: "cache", raw: data };
    }
    backoffUntil = now + TTL_MS;
    return { digest: null, origin: "static", raw: data };
  } catch {
    const picked = selectDigest(previous, null, true);
    backoffUntil = now + TTL_MS;
    if (picked.digest) {
      remember(picked.digest, now, "cache", false);
      return { digest: picked.digest, origin: "cache", raw: null };
    }
    return { digest: null, origin: "static", raw: null };
  }
}

async function loadCityDigest(now = Date.now()): Promise<Loaded> {
  if (memory && now - memory.at < TTL_MS) {
    return { digest: memory.data, origin: memory.origin, raw: memory.data };
  }
  if (!memory) {
    const saved = readDisk();
    if (saved && now - saved.at < TTL_MS) {
      memory = { at: saved.at, data: saved.data, origin: "live" };
      return { digest: saved.data, origin: "live", raw: saved.data };
    }
  }
  if (now < backoffUntil) {
    if (memory) return { digest: memory.data, origin: "cache", raw: memory.data };
    const saved = readDisk();
    if (saved) return { digest: saved.data, origin: "cache", raw: saved.data };
    return { digest: null, origin: "static", raw: null };
  }
  if (!flight) {
    flight = runCrawl(now).finally(() => {
      flight = null;
    });
  }
  return flight;
}

/** Сводка с диска или из памяти, без нового обхода лент. Редактура не должна дергать источники. */
export function peekCachedDigest(): CityDigest | null {
  if (memory) return memory.data;
  return readDisk()?.data ?? null;
}

async function withLlm(digest: CityDigest, now: number): Promise<CityDigest> {
  try {
    return applyLlmEdits(digest, await Promise.resolve(resultsStore().read(now)));
  } catch {
    return digest;
  }
}

function freshDisk(now: number): Loaded | null {
  const saved = readDisk();
  if (!saved || now - saved.at >= TTL_MS) return null;
  return { digest: saved.data, origin: "cache", raw: saved.data };
}

/** One crawl at a time. The other copy, during a deploy, keeps the cache it already has. */
async function runCrawl(now: number): Promise<Loaded> {
  let acquired = false;
  try {
    acquired = await Promise.resolve(crawlLock.tryAcquire(now));
  } catch {
    acquired = true;
  }
  if (!acquired) {
    const saved = freshDisk(now);
    if (saved) return saved;
    await new Promise((resolve) => setTimeout(resolve, 1200));
    const again = freshDisk(now);
    if (again) return again;
  }
  try {
    return await crawl(now);
  } finally {
    if (acquired) {
      try {
        await Promise.resolve(crawlLock.release());
      } catch {
        // Срок замка всё равно его отпустит.
      }
    }
  }
}

export async function getCityDigest(): Promise<CityDigest> {
  const now = Date.now();
  const loaded = await loadCityDigest(now);
  return await withLlm(loaded.digest ?? loaded.raw ?? emptyDigest(now), now);
}

export async function getCityPages(now = Date.now()): Promise<PageBundle> {
  try {
    const loaded = await loadCityDigest(now);
    const origin =
      loaded.origin === "cache" ? "cache" : loaded.origin === "live" ? "live" : "static";
    if (!loaded.digest || origin === "static") return pagesFromDigest(null, "static", now);
    return pagesFromDigest(await withLlm(loaded.digest, now), origin, now);
  } catch {
    return pagesFromDigest(null, "static", now);
  }
}
