import { buildDigest, type CityDigest } from "./city-feed.ts";
import pipelineFile from "./data/pipeline.json" with { type: "json" };

export type DigestSource = {
  source: string;
  title: string;
  cityOnly: boolean;
  pages: number;
};

type PipelineFile = {
  pipeline: { handle: string; title: string; cityOnly: boolean; pages: number }[];
};

export function pipelineSources(file: PipelineFile = pipelineFile): DigestSource[] {
  return file.pipeline.map((entry) => ({
    source: entry.handle,
    title: entry.title,
    cityOnly: entry.cityOnly,
    pages: entry.pages,
  }));
}

const SOURCES = pipelineSources();

const TTL_MS = 20 * 60 * 1000;

let cache: { at: number; data: CityDigest } | null = null;

async function pull(source: string, pages: number): Promise<{ html?: string; error?: string }> {
  const chunks: string[] = [];
  let before = "";
  try {
    for (let page = 0; page < pages; page++) {
      const url = `https://t.me/s/${source}` + (before ? `?before=${before}` : "");
      const response = await fetch(url, {
        headers: { "user-agent": "KrasnoarmeyskSegodnya/1.0" },
        signal: AbortSignal.timeout(12_000),
      });
      if (!response.ok) return { error: `HTTP ${response.status}`, html: chunks.join("\n") || undefined };
      const html = await response.text();
      if (!html.includes("tgme_widget_message")) break;
      chunks.push(html);
      const ids = [...html.matchAll(/data-post="[^"]+\/(\d+)"/g)].map((match) => Number(match[1]));
      if (!ids.length) break;
      before = String(Math.min(...ids));
    }
    if (!chunks.length) return { error: "пустой ответ" };
    return { html: chunks.join("\n") };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "сеть", html: chunks.join("\n") || undefined };
  }
}

export async function getCityDigest(): Promise<CityDigest> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.data;
  const batches = await Promise.all(
    SOURCES.map(async (source) => ({ ...source, ...(await pull(source.source, source.pages)) })),
  );
  const data = buildDigest(batches);
  if (data.sources.some((source) => source.ok)) cache = { at: Date.now(), data };
  else if (cache) return { ...cache.data, updatedAt: cache.data.updatedAt };
  return data;
}
