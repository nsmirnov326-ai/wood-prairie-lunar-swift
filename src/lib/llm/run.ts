import type { CityDigest, CityItem } from "../city-feed.ts";
import { ensureCachedDigest, peekCachedDigest } from "../city-feed.server.ts";
import { budgetStore, type BudgetState, type BudgetStore } from "./budget.ts";
import { requestEdit, type FetchLike } from "./client.ts";
import { readLlmConfig, type LlmConfig } from "./config.ts";
import { GUARD_VERSION, guardModelFields } from "./guard.ts";
import { lockStore, type RunLock } from "./lock.ts";
import { payloadChars, payloadFor } from "./prompt.ts";
import {
  emptySnapshot,
  resultsStore,
  type HideReason,
  type LlmSnapshot,
  type ResultsStore,
  type StoredItem,
} from "./results.ts";
import { syncStoredRewrites } from "../archive/store.ts";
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
};

const inflight = new WeakMap<RunLock, Promise<CycleReport>>();

function timeOf(item: CityItem): number {
  const value = Date.parse(item.at);
  return Number.isNaN(value) ? 0 : value;
}

/** Выше мягкого лимита запрос всё ещё один, но только чтобы уложиться в суточный бюджет. */
export const HARD_INPUT_CHARS = 28_000;

/** Сколько материалов обязан увезти один запрос, чтобы очередь влезла в остаток бюджета. */
export function minBatchCount(pending: number, budgetLeft: number): number {
  if (pending <= 0 || budgetLeft <= 0) return 1;
  return Math.max(1, Math.ceil(pending / budgetLeft));
}

/**
 * Новые новости раньше старых. В один запрос помещается batchSize и лимит символов.
 * Если иначе 50 запросов не покроют очередь, в тот же запрос кладётся ещё текст,
 * пока он не упрётся в жёсткий потолок.
 */
export function selectBatch(
  items: readonly CityItem[],
  size: number,
  maxChars: number,
  minCount = 1,
): CityItem[] {
  const hard = Math.max(maxChars, HARD_INPUT_CHARS);
  const room = Math.min(12, Math.max(size, minCount));
  const sorted = [...items].sort((a, b) => timeOf(b) - timeOf(a) || a.id.localeCompare(b.id));
  const batch: CityItem[] = [];
  let chars = 0;
  for (const item of sorted) {
    if (batch.length >= room) break;
    const len = payloadChars(payloadFor([item]));
    const next = chars + len;
    if (batch.length > 0 && next > hard) break;
    if (batch.length > 0 && next > maxChars && batch.length >= minCount) break;
    batch.push(item);
    chars = next;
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

function needsRewrite(item: CityItem, stored: StoredItem | undefined): boolean {
  if (!stored) return true;
  if ((stored.guardVersion ?? 0) < GUARD_VERSION) return true;
  const known = stored.sourceChars ?? 0;
  return known > 0 && item.text.length - known > 400 && item.text.length > known * 1.35;
}

function pendingOf(digest: CityDigest, snapshot: LlmSnapshot): CityItem[] {
  return storyList(digest).filter((item) => needsRewrite(item, snapshot.items[item.id]));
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
  };
}

async function execute(deps: CycleDeps): Promise<CycleReport> {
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
  const snapshot = await Promise.resolve(deps.results.read(now));
  const pending = digest ? pendingOf(digest, snapshot) : [];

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

  const batch = selectBatch(
    pending,
    config.batchSize,
    config.maxInputChars,
    minBatchCount(pending.length, config.dailyBudget - budget.used),
  );
  if (!batch.length) {
    budget = stamp(budget, now);
    await Promise.resolve(deps.budget.write(budget));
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

  const payload = payloadFor(batch);
  let attempts = 0;
  let spent = 0;
  let invalidAttempts = 0;
  let accepted: ParsedBatch | null = null;
  let error: string | null = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    budget = await Promise.resolve(deps.budget.read(now));
    if (budget.used >= config.dailyBudget) break;
    attempts += 1;
    const chars = payloadChars(payload);
    const outcome = await requestEdit({
      config,
      payload,
      fetchImpl: deps.fetchImpl,
      maxTokens: Math.min(8192, Math.max(1500, Math.ceil(chars / 2) + 600)),
    });
    if (outcome.kind === "network") {
      error = "network";
      break;
    }
    spent += 1;
    budget = { ...budget, used: budget.used + 1, lastRunAt: new Date(now).toISOString() };
    await Promise.resolve(deps.budget.write(budget));
    if (outcome.kind === "http") {
      error = `http ${outcome.status}`;
      break;
    }
    if (outcome.kind === "invalid") {
      invalidAttempts += 1;
      continue;
    }
    accepted = outcome.batch;
    break;
  }

  if (!accepted) {
    if (invalidAttempts > 0 && !error) markInvalid(batch, snapshot, now);
    if (invalidAttempts > 0 && !error) await Promise.resolve(deps.results.write(snapshot));
    const left = digest
      ? pendingOf(digest, await Promise.resolve(deps.results.read(now))).length
      : 0;
    return finish({
      requested: spent > 0,
      sent: 0,
      attempts,
      pending: left,
      skipped: null,
      hidden: [],
      error,
    });
  }

  const hidden = storeAccepted(batch, accepted, snapshot, now);
  await Promise.resolve(deps.results.write(snapshot));
  await syncStoredRewrites(snapshot, deps.now);
  return finish({
    requested: true,
    sent: batch.length,
    attempts,
    pending: digest ? pendingOf(digest, snapshot).length : 0,
    skipped: null,
    hidden,
    error: null,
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

function markInvalid(batch: readonly CityItem[], snapshot: LlmSnapshot, now: number) {
  for (const item of batch) snapshot.items[item.id] = blank(item, now, "invalid");
}

function blank(item: CityItem, now: number, fallback: StoredItem["fallback"]): StoredItem {
  return {
    id: item.id,
    savedAt: now,
    headline: null,
    lead: null,
    body: null,
    category: null,
    verdict: "publish",
    reason: null,
    fallback,
    guardVersion: GUARD_VERSION,
    sourceChars: item.text.length,
  };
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
      snapshot.items[item.id] = blank(item, now, "invalid");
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

export async function readLlmSnapshot(now = Date.now()): Promise<LlmSnapshot> {
  try {
    return await Promise.resolve(resultsStore().read(now));
  } catch {
    return emptySnapshot();
  }
}
