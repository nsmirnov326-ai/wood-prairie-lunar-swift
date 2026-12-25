import { timingSafeEqual } from "node:crypto";
import { peekCachedDigest } from "../city-feed.server.ts";
import { budgetStore, type BudgetStore } from "./budget.ts";
import { isLongRunningServer, readLlmConfig } from "./config.ts";
import { resultsStore, type ResultsStore } from "./results.ts";
import { queueStats, runLlmCycle, type CycleReport } from "./run.ts";
import type { CityDigest } from "../city-feed.ts";

export type LlmStatus = {
  enabled: boolean;
  model: string;
  requestsUsedToday: number;
  dailyBudget: number;
  day: string;
  lastRunAt: string | null;
  pending: number;
  failed: number;
  lastError: string | null;
  hidden: number;
  intervalMs: number;
  scheduler: "interval" | "cron";
  imagesEnabled: boolean;
  imagesToday: number;
  imagesCap: number;
  imagesErrors: number;
};

export async function readStatus(
  now = Date.now(),
  deps?: { budget?: BudgetStore; results?: ResultsStore; peek?: () => CityDigest | null },
): Promise<LlmStatus> {
  const config = readLlmConfig();
  const budget = await Promise.resolve((deps?.budget ?? budgetStore()).read(now));
  const snapshot = await Promise.resolve((deps?.results ?? resultsStore()).read(now));
  let pending = 0;
  let failed = 0;
  let lastError: string | null = snapshot.lastError ?? null;
  try {
    const digest = (deps?.peek ?? peekCachedDigest)();
    const queue = queueStats(digest, snapshot, now);
    pending = queue.pending;
    failed = queue.failed;
    lastError = queue.lastError;
    const { archiveQueueCounts } = await import("../archive/store.ts");
    const archived = await archiveQueueCounts();
    if (archived) {
      pending = archived.pending;
      failed = archived.failed;
    }
  } catch {
    pending = 0;
  }
  let imagesEnabled = false;
  let imagesToday = 0;
  let imagesCap = 30;
  let imagesErrors = 0;
  try {
    const { imageStatus } = await import("../photos/run.ts");
    const images = await imageStatus(now);
    imagesEnabled = images.cfEnabled;
    imagesToday = images.cfToday;
    imagesCap = images.cfCap;
    imagesErrors = images.cfErrors;
  } catch {
    imagesEnabled = false;
  }
  return {
    enabled: config.enabled,
    model: config.model,
    requestsUsedToday: budget.used,
    dailyBudget: config.dailyBudget,
    day: budget.day,
    lastRunAt: budget.lastRunAt,
    pending,
    failed,
    lastError,
    hidden: Object.values(snapshot.items).filter(
      (item) => item.verdict === "hide" && item.fallback !== "invalid",
    ).length,
    intervalMs: config.intervalMs,
    scheduler: isLongRunningServer() ? "interval" : "cron",
    imagesEnabled,
    imagesToday,
    imagesCap,
    imagesErrors,
  };
}

export async function handleLlmStatus(now = Date.now()): Promise<Response> {
  return Response.json(await readStatus(now), { headers: { "cache-control": "no-store" } });
}

function providedToken(request: Request): string | null {
  const header = request.headers.get("authorization") ?? "";
  if (header.toLowerCase().startsWith("bearer ")) return header.slice(7).trim() || null;
  return request.headers.get("x-llm-token")?.trim() || null;
}

function tokenMatches(provided: string | null, expected: string): boolean {
  if (!provided) return false;
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export async function handleLlmRun(
  request: Request,
  options?: { run?: () => Promise<CycleReport>; token?: string | null },
): Promise<Response> {
  const token = options && "token" in options ? (options.token ?? null) : readLlmConfig().cronToken;
  if (!token || !tokenMatches(providedToken(request), token)) {
    return Response.json(
      { error: "unauthorized" },
      { status: 401, headers: { "cache-control": "no-store" } },
    );
  }
  const report = await (options?.run ?? (() => runLlmCycle()))();
  return Response.json(publicReport(report), { headers: { "cache-control": "no-store" } });
}

/** Ответ крону: счётчики и причины скрытия, без текстов новостей и без ключа. */
export function publicReport(report: CycleReport) {
  return {
    enabled: report.enabled,
    requested: report.requested,
    sent: report.sent,
    attempts: report.attempts,
    requestsUsedToday: report.requestsUsedToday,
    dailyBudget: report.dailyBudget,
    pending: report.pending,
    skipped: report.skipped,
    hidden: report.hidden,
    error: report.error,
  };
}
