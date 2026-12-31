import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { buildDigest, type CityDigest, type SourceScope } from "./city-feed.ts";
import pipelineFile from "./data/pipeline.json" with { type: "json" };
import { pagesFromDigest, selectDigest, type PageBundle, type PageOrigin, type SlotLine } from "./digest-view.ts";
import { activePanels, panelFacts, type PanelKind } from "./panels.ts";
import { createJsonSeenStore } from "./dedup/store.ts";
import type { DedupStats, SeenStore } from "./dedup/types.ts";
import { readEnv } from "./env.server.ts";
import { globalSlot } from "./llm/disk.ts";
import { createDurableLock, type RunLock } from "./llm/lock.ts";
import { applyLlmEdits } from "./llm/merge.ts";
import { resultsStore } from "./llm/results.ts";
import { enrichHtmlArticles } from "./sources/enrich.ts";
import { persistCityDigest } from "./archive/store.ts";
import { archiveHref } from "./archive/query.ts";
import { loadSources } from "./sources/load.server.ts";

export type SourceType = "telegram" | "html" | "vk";

export type DigestSource = {
  source: string;
  title: string;
  scope: SourceScope;
  pages: number;
  type: SourceType;
  adapter: string;
  url?: string;
  domain?: string;
};

type PipelineEntry = {
  handle: string;
  title: string;
  scope?: string;
  pages: number;
  type?: string;
  adapter?: string;
  url?: string;
  domain?: string;
};

type PipelineFile = { pipeline: PipelineEntry[] };

export function asScope(value: unknown): SourceScope {
  if (value === "city" || value === "district" || value === "region" || value === "federal") return value;
  return "region";
}

export function pipelineSources(file: PipelineFile = pipelineFile): DigestSource[] {
  return file.pipeline.map((entry) => ({
    source: entry.handle,
    title: entry.title,
    scope: asScope(entry.scope),
    pages: entry.pages,
    type: entry.type === "html" ? "html" : entry.type === "vk" ? "vk" : "telegram",
    adapter: entry.adapter ?? (entry.type === "vk" ? "vk" : "telegram"),
    url: entry.url,
    domain: entry.domain,
  }));
}

const SOURCES = pipelineSources();

const TTL_MS = 20 * 60 * 1000;
const DIGEST_RUNTIME = Symbol.for("krasno.cityDigest.runtime");

type Entry = {
  at: number;
  data: CityDigest;
  origin: Exclude<PageOrigin, "static">;
  file: string;
};
type Loaded = { digest: CityDigest | null; origin: PageOrigin; raw: CityDigest | null };
type DigestRuntime = {
  memory: Entry | null;
  flight: Promise<Loaded> | null;
  backoffUntil: number;
  seen: SeenStore | null;
  crawlLock: RunLock | null;
};

function digestCacheFile(): string {
  return readEnv("CITY_DIGEST_CACHE") || join(process.cwd(), ".cache", "city-digest.json");
}

function runtime(): DigestRuntime {
  return globalSlot(
    DIGEST_RUNTIME,
    (): DigestRuntime => ({
      memory: null,
      flight: null,
      backoffUntil: 0,
      seen: null,
      crawlLock: null,
    }),
  );
}

function ownMemory(): Entry | null {
  const memory = runtime().memory;
  if (!memory || memory.file !== digestCacheFile()) return null;
  return memory;
}

function seenStore(): SeenStore {
  const slot = runtime();
  if (!slot.seen) slot.seen = createJsonSeenStore();
  return slot.seen;
}

function crawlLock(): RunLock {
  const slot = runtime();
  if (!slot.crawlLock) slot.crawlLock = createDurableLock("crawl");
  return slot.crawlLock;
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
    const parsed = JSON.parse(readFileSync(digestCacheFile(), "utf8")) as {
      at?: unknown;
      data?: unknown;
    };
    if (typeof parsed.at !== "number" || !isDigest(parsed.data)) return null;
    if (!parsed.data.sources.some((source) => source.ok)) return null;
    return { at: parsed.at, data: parsed.data };
  } catch {
    return null;
  }
}

function writeDisk(entry: { at: number; data: CityDigest }) {
  try {
    const file = digestCacheFile();
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(entry));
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
  runtime().memory = { at, data, origin, file: digestCacheFile() };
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
  const previous = ownMemory()?.data ?? readDisk()?.data ?? null;
  try {
    const loaded = await loadSources(SOURCES);
    const data = buildDigest(await enrichHtmlArticles(loaded), now, { seen: seenStore() });
    const picked = selectDigest(previous, data, false);
    if (picked.digest && picked.origin === "live") {
      remember(picked.digest, now, "live", true);
      runtime().backoffUntil = 0;
      try {
        await persistCityDigest(data, now);
      } catch (error) {
        const message = error instanceof Error ? error.message : "error";
        console.error(`[archive] запись не удалась: ${message}`);
      }
      return { digest: picked.digest, origin: "live", raw: data };
    }
    if (picked.digest) {
      remember(picked.digest, now, "cache", false);
      runtime().backoffUntil = now + TTL_MS;
      return { digest: picked.digest, origin: "cache", raw: data };
    }
    runtime().backoffUntil = now + TTL_MS;
    return { digest: null, origin: "static", raw: data };
  } catch {
    const picked = selectDigest(previous, null, true);
    runtime().backoffUntil = now + TTL_MS;
    if (picked.digest) {
      remember(picked.digest, now, "cache", false);
      return { digest: picked.digest, origin: "cache", raw: null };
    }
    return { digest: null, origin: "static", raw: null };
  }
}

async function loadCityDigest(now = Date.now()): Promise<Loaded> {
  const slot = runtime();
  const memory = ownMemory();
  if (memory && now - memory.at < TTL_MS) {
    return { digest: memory.data, origin: memory.origin, raw: memory.data };
  }
  if (!memory) {
    const saved = readDisk();
    if (saved && now - saved.at < TTL_MS) {
      slot.memory = { at: saved.at, data: saved.data, origin: "live", file: digestCacheFile() };
      return { digest: saved.data, origin: "live", raw: saved.data };
    }
  }
  if (now < slot.backoffUntil) {
    if (memory) return { digest: memory.data, origin: "cache", raw: memory.data };
    const saved = readDisk();
    if (saved) return { digest: saved.data, origin: "cache", raw: saved.data };
    return { digest: null, origin: "static", raw: null };
  }
  if (!slot.flight) {
    slot.flight = runCrawl(now).finally(() => {
      runtime().flight = null;
    });
  }
  return slot.flight;
}

/** Сводка с диска или из памяти, без нового обхода лент. Редактура не должна дергать источники. */
export function peekCachedDigest(): CityDigest | null {
  const memory = ownMemory();
  if (memory) return memory.data;
  return readDisk()?.data ?? null;
}

/**
 * Таймер редактуры вызывает это перед проходом, если сводки ещё нет в памяти.
 * Свежий кэш (20 минут) возвращается как есть: источники, включая чужие адреса,
 * чаще этого срока не запрашиваются.
 */
export async function ensureCachedDigest(now = Date.now()): Promise<CityDigest | null> {
  const loaded = await loadCityDigest(now);
  return loaded.digest ?? loaded.raw;
}

async function withLlm(digest: CityDigest, now: number): Promise<CityDigest> {
  try {
    // Кэш сводки хранит сырые тексты. Правки читаются заново на каждый запрос,
    // поэтому двадцатиминутный кэш не прячет уже готовую редактуру.
    return applyLlmEdits(digest, await Promise.resolve(resultsStore().read(now)), now);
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
    acquired = await Promise.resolve(crawlLock().tryAcquire(now));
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
        await Promise.resolve(crawlLock().release());
      } catch {
        // Срок замка всё равно его отпустит.
      }
    }
  }
}

function panelSlots(digest: CityDigest, now: number): PageBundle["slots"] {
  const items = (digest.catalog?.length ? digest.catalog : digest.items).map((item) => ({
    id: item.id,
    at: item.at,
    title: item.title,
    text: item.text,
    url: item.url,
  }));
  const groups = activePanels(items, now);
  const quiet = {
    water: "Свежих сообщений о воде нет",
    power: "Свежих сообщений о свете нет",
    road: "Свежих сообщений о дорогах нет",
  };
  const one = (kind: PanelKind): SlotLine => {
    const rows = groups[kind];
    if (!rows.length) return { state: "no", line: quiet[kind] };
    if (rows.length === 1) {
      return { state: "yes", line: panelFacts(`${rows[0]!.title}\n${rows[0]!.text}`), url: archiveHref(rows[0]!.id, rows[0]!.title) };
    }
    return {
      state: "yes",
      line: "Несколько сообщений",
      lines: rows.map((row) => ({
        text: panelFacts(`${row.title}\n${row.text}`),
        href: archiveHref(row.id, row.title),
      })),
    };
  };
  return { water: one("water"), power: one("power"), road: one("road") };
}

async function withAdmin(digest: CityDigest): Promise<CityDigest> {
  try {
    const { overlayAdmin } = await import("./admin/store.ts");
    return await overlayAdmin(digest);
  } catch {
    return digest;
  }
}

export async function getCityDigest(): Promise<CityDigest> {
  const now = Date.now();
  const loaded = await loadCityDigest(now);
  return await withAdmin(await withLlm(loaded.digest ?? loaded.raw ?? emptyDigest(now), now));
}

async function withStoredFeed(pages: PageBundle, now: number): Promise<PageBundle> {
  try {
    const { loadStoredFeed } = await import("./archive/feed.ts");
    const stored = await loadStoredFeed(now);
    if (!stored) return pages;
    return {
      ...pages,
      origin: pages.origin === "static" ? "cache" : pages.origin,
      news: stored.home,
      notices: stored.notices,
      events: stored.events,
    };
  } catch {
    return pages;
  }
}

async function withCityStatus(pages: PageBundle, now: number): Promise<PageBundle> {
  try {
    const { overlayCityPages } = await import("./city-status.ts");
    return await overlayCityPages(pages, now);
  } catch {
    return pages;
  }
}

export function peekAutomaticCitySlots(now = Date.now()): PageBundle["slots"] | null {
  const digest = peekCachedDigest();
  return digest ? panelSlots(digest, now) : null;
}

export async function getAutomaticCitySlots(now = Date.now()): Promise<PageBundle["slots"]> {
  const peeked = peekAutomaticCitySlots(now);
  if (peeked) return peeked;
  const pages = await getCityPages(now, { overlay: false });
  return pages.slots;
}

export async function getCityPages(now = Date.now(), options: { overlay?: boolean } = {}): Promise<PageBundle> {
  let pages: PageBundle;
  try {
    const loaded = await loadCityDigest(now);
    const origin =
      loaded.origin === "cache" ? "cache" : loaded.origin === "live" ? "live" : "static";
    pages =
      !loaded.digest || origin === "static"
        ? pagesFromDigest(null, "static", now)
        : {
            ...pagesFromDigest(await withAdmin(await withLlm(loaded.digest, now)), origin, now),
            slots: panelSlots(loaded.digest, now),
          };
  } catch {
    pages = pagesFromDigest(null, "static", now);
  }
  pages = await withStoredFeed(pages, now);
  if (options.overlay === false) return pages;
  return withCityStatus(pages, now);
}
