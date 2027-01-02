import { archiveHref } from "../archive/query.ts";
import { notifyIndexNow } from "../indexnow.ts";
import { SITE_URL } from "../seo.ts";
import type { CityDigest, CityItem } from "../city-feed.ts";
import { ensureCachedDigest, peekCachedDigest } from "../city-feed.server.ts";
import { budgetStore, type BudgetState, type BudgetStore } from "./budget.ts";
import { failureLine, requestEdit, requestTriage, type FetchLike } from "./client.ts";
import { readLlmConfig, type LlmConfig } from "./config.ts";
import { GUARD_VERSION, guardModelFields } from "./guard.ts";
import { lockStore, type RunLock } from "./lock.ts";
import { sameHeadline, sourceTitleLine, tooSimilar } from "./overlap.ts";
import { payloadChars, payloadFor, SYSTEM_PROMPT, TRIAGE_PROMPT, triagePayload } from "./prompt.ts";
import {
  emptySnapshot,
  resultsStore,
  type HideReason,
  type LlmSnapshot,
  type ResultsStore,
  type StoredItem,
} from "./results.ts";
import {
  listRewriteQueue,
  readRewriteItem,
  readRewriteStates,
  resetStoredRewriteAttempts,
  syncStoredRewrites,
} from "../archive/store.ts";
import { digestItemIsFresh, mergeArchiveRewriteState } from "./freshness.ts";
import type { ParsedBatch } from "./schema.ts";

export type CycleSkip = "disabled" | "budget" | "idle" | "locked" | null;

export type CycleReport = {
  enabled: boolean;
  requested: boolean;
  sent: number;
  attempts: number;
  requestsUsedToday: number;
  dailyBudget: number;
  pending: number;
  skipped: CycleSkip;
  hidden: { id: string; reason: HideReason }[];
  error: string | null;
};

export type CycleDeps = {
  now: number;
  config: LlmConfig;
  fetchImpl: FetchLike;
  budget: BudgetStore;
  results: ResultsStore;
  lock: RunLock;
  digest: CityDigest | null;
  usePeek: boolean;
  peek: () => CityDigest | null;
  load: () => Promise<CityDigest | null>;
  log: (report: CycleReport) => void;
  readPoster?: (item: CityItem) => Promise<string>;
  /** Ручной запуск одной записи: без суточной черты и без остальных из очереди. */
  onlyId?: string;
  /** В старых тестах даты нарочно старше суток. В бою черта всегда включена. */
  applyFreshness?: boolean;
  syncRewrites?: (snapshot: LlmSnapshot, now: number) => Promise<void>;
  resetRewriteAttempts?: (id: string) => Promise<void>;
};

const inflight = new WeakMap<RunLock, Promise<CycleReport>>();

function timeOf(item: CityItem): number {
  const value = Date.parse(item.at);
  return Number.isNaN(value) ? 0 : value;
}

/** Потолок ответа DeepSeek. Пачка режется так, чтобы пересказ влез в этот предел. */
export const OUTPUT_TOKEN_CAP = 8192;
export const MAX_REWRITE_ATTEMPTS = 3;

/** Оценка длины ответа: полный пересказ примерно равен источнику, плюс JSON. */
export function estimateOutputTokens(textLength: number): number {
  return Math.ceil((textLength + 500) / 1.5);
}

export function batchOutputTokens(items: readonly CityItem[]): number {
  return items.reduce((sum, item) => sum + estimateOutputTokens(payloadChars(payloadFor([item]))), 0) + 200;
}

export const REWRITE_MIN_TOKENS = 4096;

export function maxTokensForBatch(items: readonly CityItem[]): number {
  const estimate = Math.max(REWRITE_MIN_TOKENS, batchOutputTokens(items) + 256);
  return Math.min(OUTPUT_TOKEN_CAP, estimate);
}

/** Сколько материалов обязан увезти один запрос, чтобы очередь влезла в остаток бюджета. */
export function minBatchCount(pending: number, budgetLeft: number): number {
  if (pending <= 0 || budgetLeft <= 0) return 1;
  return Math.max(1, Math.ceil(pending / budgetLeft));
}

/**
 * Новые новости раньше старых.
 * Пачка ограничена числом материалов, символами входа и оценкой длины ответа.
 * Повтор сбоя уходит по одному. Ответ не раздуваем сверх потолка токенов.
 */
export function selectBatch(
  items: readonly CityItem[],
  size: number,
  maxChars: number,
  minCount = 1,
  retryAlone: (item: CityItem) => boolean = () => false,
): CityItem[] {
  const sorted = [...items].sort((a, b) => timeOf(b) - timeOf(a) || a.id.localeCompare(b.id));
  const first = sorted[0];
  if (first && retryAlone(first)) return [first];
  const pool = sorted.filter((item) => !retryAlone(item));
  const batch: CityItem[] = [];
  let chars = 0;
  for (const item of pool) {
    if (batch.length >= size) break;
    const len = payloadChars(payloadFor([item]));
    const nextChars = chars + len;
    const nextTokens = batchOutputTokens([...batch, item]);
    if (batch.length > 0 && nextTokens > OUTPUT_TOKEN_CAP - 400) break;
    if (batch.length > 0 && nextChars > maxChars && batch.length >= minCount) break;
    batch.push(item);
    chars = nextChars;
  }
  return batch;
}

/** Сколько запросов нужно, чтобы переписать весь список, не выходя за суточный бюджет. */
export function requestsForFullCoverage(
  items: readonly CityItem[],
  size: number,
  maxChars: number,
  budget = 50,
): number {
  let pending = [...items];
  let left = budget;
  let requests = 0;
  while (pending.length && left > 0 && requests <= items.length) {
    const batch = selectBatch(pending, size, maxChars, minBatchCount(pending.length, left));
    if (!batch.length) break;
    const ids = new Set(batch.map((item) => item.id));
    pending = pending.filter((item) => !ids.has(item.id));
    requests += 1;
    left -= 1;
  }
  return requests;
}

function storyList(digest: CityDigest): CityItem[] {
  return digest.catalog?.length ? digest.catalog : digest.items;
}

export function needsRewrite(item: CityItem, stored: StoredItem | undefined): boolean {
  if (!stored) return true;
  if (stored.triage === "discard" || stored.verdict === "hide") return false;
  if (stored.fallback === "invalid" && (stored.attempts ?? 0) >= MAX_REWRITE_ATTEMPTS) return false;
  if (stored.triage === "keep" && !stored.body?.trim()) return true;
  if (!stored.body?.trim() && !stored.headline?.trim() && !stored.lead?.trim() && (stored.attempts ?? 0) < MAX_REWRITE_ATTEMPTS) return true;
  if ((stored.guardVersion ?? 0) < GUARD_VERSION) return true;
  if (stored.fallback === "invalid" && (stored.attempts ?? 0) < MAX_REWRITE_ATTEMPTS) return true;
  const known = stored.sourceChars ?? 0;
  return known > 0 && item.text.length - known > 400 && item.text.length > known * 1.35;
}

function pendingOf(
  digest: CityDigest,
  snapshot: LlmSnapshot,
  now: number,
  applyFreshness: boolean,
): CityItem[] {
  return storyList(digest).filter((item) => {
    if (item.source === "krasno" || !needsRewrite(item, snapshot.items[item.id])) return false;
    return !applyFreshness || digestItemIsFresh(item, now);
  });
}

export function queueStats(
  digest: CityDigest | null,
  snapshot: LlmSnapshot,
  now = Date.now(),
  applyFreshness = true,
): { pending: number; failed: number; lastError: string | null } {
  const lastError = snapshot.lastError ?? null;
  if (!digest) return { pending: 0, failed: 0, lastError };
  const items = storyList(digest);
  let pending = 0;
  let failed = 0;
  for (const item of items) {
    const stored = snapshot.items[item.id];
    if (item.source === "krasno") continue;
    if (applyFreshness && !digestItemIsFresh(item, now)) continue;
    if (needsRewrite(item, stored)) pending += 1;
    if (stored?.fallback === "invalid") failed += 1;
  }
  return { pending, failed, lastError };
}

async function hydrateSnapshot(snapshot: LlmSnapshot, ids: readonly string[], now: number): Promise<LlmSnapshot> {
  if (!ids.length) return snapshot;
  try {
    return mergeArchiveRewriteState(snapshot, await readRewriteStates(ids), now);
  } catch {
    return snapshot;
  }
}

function defaultLog(report: CycleReport) {
  const hidden = report.hidden.map((item) => `${item.id}:${item.reason}`).join(",") || "-";
  console.info(
    `[llm] sent=${report.sent} requestsToday=${report.requestsUsedToday}/${report.dailyBudget} hidden=${hidden}`,
  );
}

export async function runLlmCycle(override: Partial<CycleDeps> = {}): Promise<CycleReport> {
  const deps = resolveDeps(override);
  const existing = inflight.get(deps.lock);
  if (existing) return existing;
  const promise = execute(deps).finally(() => {
    if (inflight.get(deps.lock) === promise) inflight.delete(deps.lock);
  });
  inflight.set(deps.lock, promise);
  return promise;
}

function resolveDeps(override: Partial<CycleDeps>): CycleDeps {
  return {
    now: override.now ?? Date.now(),
    config: override.config ?? readLlmConfig(),
    fetchImpl: override.fetchImpl ?? fetch,
    budget: override.budget ?? budgetStore(),
    results: override.results ?? resultsStore(),
    lock: override.lock ?? lockStore(),
    digest: override.digest ?? null,
    usePeek: !("digest" in override),
    peek: override.peek ?? peekCachedDigest,
    load: override.load ?? ensureCachedDigest,
    log: override.log ?? defaultLog,
    readPoster: override.readPoster,
    onlyId: override.onlyId,
    applyFreshness: override.applyFreshness ?? true,
    syncRewrites: override.syncRewrites,
    resetRewriteAttempts: override.resetRewriteAttempts,
  };
}

async function persistRewrites(deps: CycleDeps, snapshot: LlmSnapshot, now: number): Promise<void> {
  try {
    await (deps.syncRewrites ?? syncStoredRewrites)(snapshot, now);
  } catch {
    // Снимок уже записан. Архив догонит на следующем обходе.
  }
}

async function persistAttemptReset(deps: CycleDeps, id: string): Promise<void> {
  try {
    await (deps.resetRewriteAttempts ?? resetStoredRewriteAttempts)(id);
  } catch {
    // Ручной повтор всё равно идёт по снимку.
  }
}

/**
 * Старая проверка по отдельным словам помечала честный пересказ как verbatim
 * и не писала попытки в PostgreSQL. Такие свежие записи снова открываем.
 * Если архив уже сохранил 3 попытки, повтор только вручную.
 */
async function reopenBrokenVerbatim(snapshot: LlmSnapshot): Promise<string[]> {
  const candidates = Object.values(snapshot.items).filter((item) => {
    if (item.body?.trim()) return false;
    if (item.verdict === "hide" || item.triage === "discard") return false;
    if (item.fallback !== "invalid") return false;
    if ((item.lastError ?? "") !== "verbatim") return false;
    return (item.attempts ?? 0) >= MAX_REWRITE_ATTEMPTS;
  });
  if (!candidates.length) return [];
  let states: Awaited<ReturnType<typeof readRewriteStates>> = [];
  try {
    states = await readRewriteStates(candidates.map((item) => item.id));
  } catch {
    return [];
  }
  if (!states.length) return [];
  const byId = new Map(states.map((row) => [row.id, row]));
  const ids: string[] = [];
  for (const item of candidates) {
    const row = byId.get(item.id);
    if (!row) continue;
    if ((row.rewritten_body ?? "").trim()) continue;
    const attempts = Number(row.rewrite_attempts ?? 0);
    if (Number.isFinite(attempts) && attempts >= MAX_REWRITE_ATTEMPTS) continue;
    snapshot.items[item.id] = { ...item, attempts: 0 };
    ids.push(item.id);
  }
  return ids;
}

function resetManualAttempts(snapshot: LlmSnapshot, id: string): boolean {
  const stored = snapshot.items[id];
  if (!stored) return false;
  if (stored.triage === "discard" || stored.verdict === "hide") return false;
  if (stored.body?.trim() && stored.fallback === "ok") return false;
  if ((stored.attempts ?? 0) <= 0 && stored.fallback !== "invalid") return false;
  snapshot.items[id] = {
    ...stored,
    attempts: 0,
    lastError: null,
    fallback: stored.body?.trim() ? stored.fallback : "invalid",
  };
  return true;
}

const REWRITE_NOTE =
  "Перепиши своими словами. Не возвращай исходный текст дословно. Заголовок и текст должны отличаться от источника.";

async function enrichConfig(config: LlmConfig): Promise<LlmConfig> {
  try {
    const { storedLlmExtras } = await import("./settings.ts");
    const extra = await storedLlmExtras();
    const apiKey = extra.apiKey || config.apiKey;
    return {
      ...config,
      apiKey,
      enabled: Boolean(apiKey),
      systemPrompt: extra.prompt || SYSTEM_PROMPT,
    };
  } catch {
    return { ...config, systemPrompt: config.systemPrompt || SYSTEM_PROMPT };
  }
}

export function closeIds(group: readonly CityItem[], batch: ParsedBatch): Set<string> {
  const byId = new Map(batch.items.map((item) => [item.id, item]));
  const close = new Set<string>();
  for (const item of group) {
    const model = byId.get(item.id);
    if (!model || model.verdict === "hide") continue;
    const body = model.body ?? "";
    const headline = model.headline ?? "";
    if (body && tooSimilar(item.text, body)) {
      close.add(item.id);
      continue;
    }
    if (headline && sameHeadline(sourceTitleLine(item.title, item.text), headline)) close.add(item.id);
  }
  return close;
}

async function execute(deps: CycleDeps): Promise<CycleReport> {
  deps = { ...deps, config: await enrichConfig(deps.config) };
  if (!deps.config.enabled) {
    const budget = await Promise.resolve(deps.budget.read(deps.now));
    return {
      enabled: false,
      requested: false,
      sent: 0,
      attempts: 0,
      requestsUsedToday: budget.used,
      dailyBudget: deps.config.dailyBudget,
      pending: 0,
      skipped: "disabled",
      hidden: [],
      error: null,
    };
  }
  if (!(await Promise.resolve(deps.lock.tryAcquire(deps.now)))) {
    const budget = await Promise.resolve(deps.budget.read(deps.now));
    const report: CycleReport = {
      enabled: true,
      requested: false,
      sent: 0,
      attempts: 0,
      requestsUsedToday: budget.used,
      dailyBudget: deps.config.dailyBudget,
      pending: 0,
      skipped: "locked",
      hidden: [],
      error: null,
    };
    deps.log(report);
    return report;
  }
  try {
    return await editPending(deps);
  } finally {
    await Promise.resolve(deps.lock.release());
    try {
      const { cleanNewPhotos } = await import("../photos/run.ts");
      await cleanNewPhotos(deps.now);
    } catch {
      // Чистка фото не должна срывать редактуру.
    }
  }
}

async function editPending(deps: CycleDeps): Promise<CycleReport> {
  const { config, now } = deps;
  let budget = await Promise.resolve(deps.budget.read(now));
  const finish = (
    partial: Pick<
      CycleReport,
      "requested" | "sent" | "attempts" | "pending" | "skipped" | "hidden" | "error"
    >,
  ): CycleReport => {
    const report: CycleReport = {
      enabled: true,
      requestsUsedToday: budget.used,
      dailyBudget: config.dailyBudget,
      ...partial,
    };
    deps.log(report);
    return report;
  };

  const digest = await readDigest(deps);
  let snapshot = await Promise.resolve(deps.results.read(now));
  const applyFreshness = deps.applyFreshness !== false && !deps.onlyId;
  const pending: CityItem[] = [];
  const have = new Set<string>();

  if (deps.onlyId) {
    const fromDigest = digest ? storyList(digest).find((item) => item.id === deps.onlyId) : undefined;
    let chosen = fromDigest ?? null;
    try {
      chosen = (await readRewriteItem(deps.onlyId)) ?? chosen;
    } catch {
      // Архив недоступен: берём запись из текущей сводки, если она там есть.
    }
    snapshot = await hydrateSnapshot(snapshot, chosen ? [chosen.id] : [deps.onlyId], now);
    if (chosen && resetManualAttempts(snapshot, chosen.id)) {
      await Promise.resolve(deps.results.write(snapshot));
      await persistAttemptReset(deps, chosen.id);
    }
    if (chosen && chosen.source !== "krasno" && needsRewrite(chosen, snapshot.items[chosen.id])) {
      pending.push(chosen);
    }
  } else {
    const digestPending = digest ? pendingOf(digest, snapshot, now, applyFreshness) : [];
    let queued: CityItem[] = [];
    try {
      queued = await listRewriteQueue(40, now);
    } catch {
      // Очередь архива необязательна: текущая сводка всё равно уходит в модель.
    }
    const ids = [...digestPending, ...queued].map((item) => item.id);
    snapshot = await hydrateSnapshot(snapshot, ids, now);
    const reopened = await reopenBrokenVerbatim(snapshot);
    if (reopened.length) {
      await Promise.resolve(deps.results.write(snapshot));
      for (const id of reopened) await persistAttemptReset(deps, id);
    }
    await persistRewrites(deps, snapshot, now);
    for (const item of digest ? pendingOf(digest, snapshot, now, applyFreshness) : []) {
      pending.push(item);
      have.add(item.id);
    }
    for (const item of queued) {
      if (have.has(item.id) || !needsRewrite(item, snapshot.items[item.id])) continue;
      pending.push(item);
      have.add(item.id);
    }
  }

  if (budget.used >= config.dailyBudget) {
    return finish({
      requested: false,
      sent: 0,
      attempts: 0,
      pending: pending.length,
      skipped: "budget",
      hidden: [],
      error: null,
    });
  }

  const batch = [...pending].sort((a, b) => timeOf(b) - timeOf(a) || a.id.localeCompare(b.id));
  if (!batch.length) {
    budget = stamp(budget, now);
    await Promise.resolve(deps.budget.write(budget));
    await persistRewrites(deps, snapshot, now);
    return finish({
      requested: false,
      sent: 0,
      attempts: 0,
      pending: 0,
      skipped: "idle",
      hidden: [],
      error: null,
    });
  }

  let attempts = 0;
  let spent = 0;
  let sent = 0;
  const hidden: { id: string; reason: HideReason }[] = [];
  let error: string | null = null;

  const send = async (group: CityItem[]): Promise<void> => {
    if (!group.length) return;
    budget = await Promise.resolve(deps.budget.read(now));
    if (budget.used >= config.dailyBudget) return;
    const payload = payloadFor(group);
    let accepted: ParsedBatch | null = null;
    let invalidReason: string | null = null;
    let note: string | undefined;
    for (let attempt = 0; attempt < 2; attempt++) {
      budget = await Promise.resolve(deps.budget.read(now));
      if (budget.used >= config.dailyBudget) return;
      attempts += 1;
      const outcome = await requestEdit({
        config,
        payload,
        fetchImpl: deps.fetchImpl,
        maxTokens: maxTokensForBatch(group),
        systemPrompt: config.systemPrompt,
        note,
      });
      if (outcome.kind === "network") {
        error = "network";
        return;
      }
      spent += 1;
      budget = { ...budget, used: budget.used + 1, lastRunAt: new Date(now).toISOString() };
      await Promise.resolve(deps.budget.write(budget));
      if (outcome.kind === "http") {
        error = `http ${outcome.status}`;
        return;
      }
      if (outcome.kind === "truncated") {
        const reason = failureLine(outcome);
        noteFailure(reason);
        snapshot.lastError = reason;
        error = reason;
        if (group.length === 1) {
          rememberFailure(group, snapshot, now, reason);
          await Promise.resolve(deps.results.write(snapshot));
          await persistRewrites(deps, snapshot, now);
          return;
        }
        const mid = Math.ceil(group.length / 2);
        await send(group.slice(0, mid));
        await send(group.slice(mid));
        return;
      }
      if (outcome.kind === "invalid") {
        invalidReason = failureLine(outcome);
        noteFailure(invalidReason);
        snapshot.lastError = invalidReason;
        continue;
      }
      const close = closeIds(group, outcome.batch);
      if (close.size && attempt === 0) {
        note = REWRITE_NOTE;
        invalidReason = "verbatim";
        continue;
      }
      if (close.size) {
        noteFailure("verbatim");
        for (const item of group) {
          if (close.has(item.id)) rememberFailure([item], snapshot, now, "verbatim");
        }
        const kept = {
          ...outcome.batch,
          items: outcome.batch.items.filter((item) => !close.has(item.id)),
        };
        if (kept.items.length) hidden.push(...storeAccepted(group, kept, snapshot, now));
        await Promise.resolve(deps.results.write(snapshot));
        await persistRewrites(deps, snapshot, now);
        sent += group.length - close.size;
        return;
      }
      accepted = outcome.batch;
      break;
    }
    if (!accepted) {
      const reason = invalidReason ?? "invalid";
      error = reason;
      rememberFailure(group, snapshot, now, reason);
      await Promise.resolve(deps.results.write(snapshot));
      await persistRewrites(deps, snapshot, now);
      return;
    }
    hidden.push(...storeAccepted(group, accepted, snapshot, now));
    if (group.every((item) => snapshot.items[item.id]?.fallback !== "invalid")) snapshot.lastError = null;
    await Promise.resolve(deps.results.write(snapshot));
    await persistRewrites(deps, snapshot, now);
    const publishedUrls = group
      .map((item) => {
        const entry = snapshot.items[item.id];
        if (!entry || entry.verdict !== "publish" || !entry.body) return null;
        return `${SITE_URL}${archiveHref(item.id, entry.headline || item.title)}`;
      })
      .filter((u): u is string => Boolean(u));
    if (publishedUrls.length) void notifyIndexNow([...publishedUrls, `${SITE_URL}/`]);
    sent += group.length;
  };

  for (const raw of batch) {
    budget = await Promise.resolve(deps.budget.read(now));
    if (budget.used >= config.dailyBudget) break;
    let item = raw;
    try {
      const { posterVisionEligible, posterText, splitPosterEvents, readPosterImage } = await import("../photos/vision.ts");
      if (posterVisionEligible(item)) {
        const events = deps.readPoster || process.env["NODE_TEST_CONTEXT"]
          ? []
          : (await import("../photos/vision.ts")).takeVisionSlot(now)
            ? await readPosterImage(item.image ?? "", item.at, deps.fetchImpl as typeof fetch)
            : [];
        const extra = deps.readPoster ? await deps.readPoster(item) : posterText(events);
        if (extra.trim()) item = { ...item, text: `${item.text}\n\nТекст с афиши:\n${extra.trim()}` };
        if (!deps.readPoster && events.length) {
          const { savePosterSplit } = await import("../archive/store.ts");
          for (const split of splitPosterEvents(item.id, events)) {
            await savePosterSplit({
              parentId: item.id,
              id: split.id,
              date: split.event.date!,
              time: split.event.time,
              venue: split.event.venue,
              price: split.event.price,
              title: split.event.title || item.title,
              text: posterText([split.event]),
            });
          }
        }
      }
    } catch {
      // Сбой чтения афиши не останавливает проверку поста.
    }
    const stored = snapshot.items[item.id];
    if (stored?.triage !== "keep") {
      attempts += 1;
      const checked = await requestTriage({
        config,
        payload: triagePayload(item),
        fetchImpl: deps.fetchImpl,
        systemPrompt: TRIAGE_PROMPT,
      });
      if (checked.kind === "network") {
        error = "network";
        break;
      }
      spent += 1;
      budget = { ...budget, used: budget.used + 1, lastRunAt: new Date(now).toISOString() };
      await Promise.resolve(deps.budget.write(budget));
      if (checked.kind === "http") {
        error = `http ${checked.status}`;
        break;
      }
      if (checked.kind !== "triage") {
        const reason = checked.kind === "invalid" || checked.kind === "truncated" ? failureLine(checked) : "triage";
        noteFailure(reason);
        rememberFailure([item], snapshot, now, reason);
        await Promise.resolve(deps.results.write(snapshot));
        await persistRewrites(deps, snapshot, now);
        error = reason;
        continue;
      }
      if (checked.triage.decision === "discard") {
        snapshot.items[item.id] = {
          id: item.id,
          savedAt: now,
          headline: null,
          lead: null,
          body: null,
          category: checked.triage.section,
          verdict: "hide",
          reason: checked.triage.reason,
          fallback: "ok",
          guardVersion: GUARD_VERSION,
          sourceChars: item.text.length,
          attempts: 0,
          lastError: null,
          triage: "discard",
        };
        if (checked.triage.reason) hidden.push({ id: item.id, reason: checked.triage.reason });
        await Promise.resolve(deps.results.write(snapshot));
        await persistRewrites(deps, snapshot, now);
        sent += 1;
        continue;
      }
      snapshot.items[item.id] = {
        id: item.id,
        savedAt: now,
        headline: null,
        lead: null,
        body: null,
        category: checked.triage.section,
        verdict: "publish",
        reason: null,
        fallback: "ok",
        guardVersion: GUARD_VERSION,
          sourceChars: item.text.length,
          attempts: stored?.attempts ?? 0,
          lastError: null,
          triage: "keep",
      };
      await Promise.resolve(deps.results.write(snapshot));
    }
    budget = await Promise.resolve(deps.budget.read(now));
    if (budget.used >= config.dailyBudget) break;
    await send([item]);
  }
  return finish({
    requested: spent > 0,
    sent,
    attempts,
    pending: digest ? pendingOf(digest, snapshot, now, applyFreshness).length : pending.length,
    skipped: null,
    hidden,
    error: sent > 0 ? null : error,
  });
}

async function readDigest(deps: CycleDeps): Promise<CityDigest | null> {
  if (!deps.usePeek) return deps.digest;
  try {
    const loaded = await deps.load();
    if (loaded) return loaded;
  } catch {
    // Сводка не собралась. Ниже ещё раз смотрим кэш, который мог остаться на диске.
  }
  try {
    return deps.peek();
  } catch {
    return null;
  }
}

function stamp(budget: BudgetState, now: number): BudgetState {
  return { ...budget, lastRunAt: new Date(now).toISOString() };
}

function noteFailure(reason: string) {
  console.info(`[llm] fail ${reason}`);
}

function rememberFailure(
  batch: readonly CityItem[],
  snapshot: LlmSnapshot,
  now: number,
  reason: string,
) {
  snapshot.lastError = reason;
  for (const item of batch) {
    const prev = snapshot.items[item.id];
    snapshot.items[item.id] = {
      id: item.id,
      savedAt: now,
      headline: null,
      lead: null,
      body: null,
      category: null,
      verdict: "publish",
      reason: null,
      fallback: "invalid",
      guardVersion: GUARD_VERSION,
      sourceChars: item.text.length,
      attempts: (prev?.attempts ?? 0) + 1,
      lastError: reason,
      triage: prev?.triage ?? null,
    };
  }
}

function storeAccepted(
  batch: readonly CityItem[],
  parsed: ParsedBatch,
  snapshot: LlmSnapshot,
  now: number,
): { id: string; reason: HideReason }[] {
  const byId = new Map(parsed.items.map((item) => [item.id, item]));
  const rejected = new Set(parsed.rejectedIds);
  const hidden: { id: string; reason: HideReason }[] = [];
  for (const item of batch) {
    const model = byId.get(item.id);
    if (!model || rejected.has(item.id)) {
      rememberFailure([item], snapshot, now, "missing id");
      continue;
    }
    const guarded = guardModelFields(item, model, now);
    const reason = model.verdict === "hide" ? model.reason : null;
    snapshot.items[item.id] = {
      id: item.id,
      savedAt: now,
      headline: guarded.headline,
      lead: guarded.lead,
      body: guarded.body,
      category: guarded.category,
      verdict: model.verdict,
      reason,
      fallback: guarded.invented ? "invented" : "ok",
      guardVersion: GUARD_VERSION,
      sourceChars: item.text.length,
      attempts: 0,
      lastError: null,
    };
    if (model.verdict === "hide" && reason) hidden.push({ id: item.id, reason });
  }
  const clusters = new Set(
    batch.filter((item) => item.dedup.borderline).map((item) => item.dedup.clusterId),
  );
  for (const cluster of parsed.clusters) {
    if (!clusters.has(cluster.clusterId)) continue;
    snapshot.clusters[cluster.clusterId] = {
      clusterId: cluster.clusterId,
      sameStory: cluster.sameStory,
      savedAt: now,
    };
  }
  return hidden;
}

export async function runLlmForPost(id: string, override: Partial<CycleDeps> = {}): Promise<CycleReport> {
  const lock = override.lock ?? lockStore();
  const existing = inflight.get(lock);
  if (existing) await existing.catch(() => undefined);
  return runLlmCycle({ ...override, lock, onlyId: id, applyFreshness: false });
}

export async function readLlmSnapshot(now = Date.now()): Promise<LlmSnapshot> {
  try {
    return await Promise.resolve(resultsStore().read(now));
  } catch {
    return emptySnapshot();
  }
}
