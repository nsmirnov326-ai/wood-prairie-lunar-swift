import { GUARD_VERSION } from "./guard.ts";
import { HIDE_REASONS, type HideReason, type LlmSnapshot, type StoredItem } from "./results.ts";

/** Автоматическая редактура берёт только свежие записи. Ручной запуск эту черту снимает. */
export const REWRITE_FRESH_MS = 24 * 60 * 60 * 1000;

export type RewriteClock = {
  firstSeen?: string | number | Date | null;
  publishedAt?: string | number | Date | null;
  at?: string | number | Date | null;
};

export type ArchiveRewriteState = {
  id: string;
  rewritten_title: string | null;
  rewritten_lead: string | null;
  rewritten_body: string | null;
  hidden_reason: string | null;
  rewrite_attempts: number | string | null;
};

export function stampMs(value: string | number | Date | null | undefined): number {
  if (value == null || value === "") return 0;
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (value instanceof Date) {
    const time = value.getTime();
    return Number.isNaN(time) ? 0 : time;
  }
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function rewriteCutoffIso(now: number): string {
  return new Date(now - REWRITE_FRESH_MS).toISOString();
}

/**
 * Свежая запись: её только что скачали (`first_seen`) или она недавно вышла
 * (`published_at` / `at`). Редеплой диск обнуляет, эти метки в PostgreSQL остаются.
 */
export function isFreshForAutomaticRewrite(row: RewriteClock, now: number): boolean {
  const cutoff = now - REWRITE_FRESH_MS;
  const seen = stampMs(row.firstSeen);
  const posted = stampMs(row.publishedAt) || stampMs(row.at) || seen;
  return (seen > 0 && seen >= cutoff) || (posted > 0 && posted >= cutoff);
}

export function digestItemIsFresh(item: { at: string }, now: number): boolean {
  return isFreshForAutomaticRewrite({ at: item.at, publishedAt: item.at }, now);
}

function hideReason(value: string): HideReason | null {
  return (HIDE_REASONS as readonly string[]).includes(value) ? (value as HideReason) : null;
}

function attemptsOf(value: number | string | null | undefined): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** PostgreSQL переживает редеплой: пересказ, скрытие и попытки читаются оттуда, если снимок пуст. */
export function mergeArchiveRewriteState(
  snapshot: LlmSnapshot,
  rows: readonly ArchiveRewriteState[],
  now: number,
): LlmSnapshot {
  if (!rows.length) return snapshot;
  const items = { ...snapshot.items };
  for (const row of rows) {
    const prev = items[row.id];
    const body = row.rewritten_body?.trim() || "";
    const hidden = (row.hidden_reason ?? "").trim();
    const attempts = attemptsOf(row.rewrite_attempts);
    if (!body && !hidden && attempts <= 0) continue;
    const isFailed = hidden === "failed" || hidden.startsWith("failed:");
    const concealed = Boolean(hidden && !isFailed);
    const failed = isFailed || (!body && !concealed && attempts > 0);
    const next: StoredItem = {
      id: row.id,
      savedAt: prev?.savedAt ?? now,
      headline: prev?.headline ?? (row.rewritten_title?.trim() || null),
      lead: prev?.lead ?? (row.rewritten_lead?.trim() || null),
      body: prev?.body?.trim() ? prev.body : body || null,
      category: prev?.category ?? null,
      verdict: concealed ? "hide" : (prev?.verdict ?? "publish"),
      reason: concealed ? (hideReason(hidden) ?? prev?.reason ?? null) : (prev?.reason ?? null),
      fallback: failed ? "invalid" : (prev?.fallback ?? "ok"),
      guardVersion: prev?.guardVersion ?? GUARD_VERSION,
      sourceChars: prev?.sourceChars ?? 0,
      attempts: Math.max(prev?.attempts ?? 0, attempts),
      lastError: prev?.lastError ?? null,
      triage: concealed ? "discard" : body ? "keep" : (prev?.triage ?? null),
    };
    items[row.id] = next;
  }
  return { ...snapshot, items };
}
