import { z } from "zod";
import { CATEGORIES, HIDE_REASONS, type HideReason, type LlmCategory } from "./results.ts";

export type ParsedItem = {
  id: string;
  headline: string;
  lead: string;
  body: string;
  category: LlmCategory;
  verdict: "publish" | "hide";
  reason: HideReason | null;
};

export type ParsedCluster = {
  clusterId: string;
  sameStory: boolean;
};

export type ParsedBatch = {
  items: ParsedItem[];
  clusters: ParsedCluster[];
  /** id, которые модель вернула, но схема ответа не приняла */
  rejectedIds: string[];
};

const REASON_ALIASES: Record<string, HideReason> = {
  illegal: "illegal",
  insults: "insults",
  unverified_accusation: "unverified_accusation",
  other_town: "other_town",
  spam: "spam",
  "призывы к незаконным действиям": "illegal",
  "призыв к незаконным действиям": "illegal",
  оскорбления: "insults",
  оскорбление: "insults",
  "непроверенные обвинения": "unverified_accusation",
  "непроверенное обвинение": "unverified_accusation",
  "другой город": "other_town",
  "другой населенный пункт": "other_town",
  "другой населённый пункт": "other_town",
  спам: "spam",
  реклама: "spam",
  "спам/реклама": "spam",
};

const CATEGORY_ALIASES: Record<string, LlmCategory> = {
  news: "news",
  новости: "news",
  новость: "news",
  жкх: "жкх",
  транспорт: "транспорт",
  афиша: "афиша",
  объявления: "объявления",
  объявление: "объявления",
  other: "other",
  другое: "other",
};

const ItemSchema = z.object({
  id: z.string().min(1),
  headline: z.string(),
  lead: z.string(),
  body: z.string(),
  category: z.enum(CATEGORIES),
  verdict: z.enum(["publish", "hide"]),
  reason: z.enum(HIDE_REASONS).nullable(),
});

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function normalizeReason(value: unknown): HideReason | null | undefined {
  if (value == null || value === "") return null;
  if (typeof value !== "string") return undefined;
  return REASON_ALIASES[value.trim().toLowerCase().replace(/ё/g, "е")];
}

function normalizeCategory(value: unknown): LlmCategory | undefined {
  if (typeof value !== "string") return undefined;
  return CATEGORY_ALIASES[value.trim().toLowerCase().replace(/ё/g, "е")];
}

function parseItem(value: unknown): { item: ParsedItem } | { id: string | null } {
  const record = asRecord(value);
  const id = record && typeof record.id === "string" && record.id ? record.id : null;
  if (!record) return { id };
  const reason = normalizeReason(record.reason);
  const category = normalizeCategory(record.category);
  const verdict = record.verdict === "hide" || record.verdict === "publish" ? record.verdict : null;
  if (!id || !category || !verdict || reason === undefined) return { id };
  if (verdict === "hide" && !reason) return { id };
  const parsed = ItemSchema.safeParse({
    id,
    headline: typeof record.headline === "string" ? record.headline : "",
    lead: typeof record.lead === "string" ? record.lead : "",
    body: typeof record.body === "string" ? record.body : "",
    category,
    verdict,
    reason: verdict === "publish" ? null : reason,
  });
  if (!parsed.success) return { id };
  return { item: parsed.data };
}

function parseCluster(value: unknown): ParsedCluster | null {
  const record = asRecord(value);
  if (!record || typeof record.clusterId !== "string" || !record.clusterId) return null;
  const same = record.sameStory;
  const sameStory =
    same === true || same === "true" ? true : same === false || same === "false" ? false : null;
  if (sameStory === null) return null;
  return { clusterId: record.clusterId, sameStory };
}

/** Снимаем обёртку ```json, пояснения вокруг и прямой ответ chat.completions. */
export function extractJsonText(raw: string): string {
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const fenced = withoutThink.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = (fenced?.[1] ?? withoutThink).trim();
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start >= 0 && end > start) return body.slice(start, end + 1);
  return body;
}

export type TriageResult = {
  decision: "keep" | "discard";
  section: LlmCategory;
  reason: HideReason | null;
};

export function parseTriageContent(raw: string): TriageResult | null {
  let value: unknown;
  try {
    value = JSON.parse(extractJsonText(raw));
  } catch {
    return null;
  }
  const record = asRecord(value);
  if (!record) return null;
  const decision = record.decision === "keep" || record.decision === "discard" ? record.decision : null;
  const section = normalizeCategory(record.section);
  const reason = normalizeReason(record.reason);
  if (!decision || !section || reason === undefined) return null;
  if (decision === "discard" && !reason) return null;
  return { decision, section, reason: decision === "keep" ? null : reason };
}

export function parseModelContent(raw: string): ParsedBatch | null {
  let value: unknown;
  try {
    value = JSON.parse(extractJsonText(raw));
  } catch {
    return null;
  }
  const record = asRecord(value);
  if (!record || !Array.isArray(record.items)) return null;
  const items: ParsedItem[] = [];
  const rejectedIds: string[] = [];
  for (const entry of record.items) {
    const parsed = parseItem(entry);
    if ("item" in parsed) items.push(parsed.item);
    else if (parsed.id) rejectedIds.push(parsed.id);
  }
  const clusters: ParsedCluster[] = [];
  if (Array.isArray(record.clusters)) {
    for (const entry of record.clusters) {
      const cluster = parseCluster(entry);
      if (cluster) clusters.push(cluster);
    }
  }
  return { items, clusters, rejectedIds };
}
