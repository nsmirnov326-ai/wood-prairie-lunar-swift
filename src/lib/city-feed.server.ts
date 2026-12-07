import { buildDigest, type CityDigest } from "./city-feed.ts";
import pipelineFile from "./data/pipeline.json" with { type: "json" };
import { createJsonSeenStore } from "./dedup/store.ts";
import type { SeenStore } from "./dedup/types.ts";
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

let cache: { at: number; data: CityDigest } | null = null;
let seen: SeenStore | null = null;

function seenStore(): SeenStore {
  if (!seen) seen = createJsonSeenStore();
  return seen;
}

export async function getCityDigest(): Promise<CityDigest> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.data;
  const batches = await loadSources(SOURCES);
  const data = buildDigest(batches, Date.now(), { seen: seenStore() });
  if (data.sources.some((source) => source.ok)) cache = { at: Date.now(), data };
  else if (cache) return { ...cache.data, updatedAt: cache.data.updatedAt };
  return data;
}
