import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { classify, type CityDigest, type CityItem, type CityMember, type DigestOutage } from "../city-feed.ts";
import { ensureCachedDigest } from "../city-feed.server.ts";
import { presentDigest } from "../digest-view.ts";
import { splitSentences } from "../sentences.ts";
import { createBudgetStore, createMemoryBudget, createRedisBudget } from "./budget.ts";
import type { FetchLike } from "./client.ts";
import { readLlmConfig, type LlmConfig } from "./config.ts";
import {
  GUARD_VERSION,
  categoryChangeAllowed,
  hasUpcomingEventDate,
  rewriteCutsOff,
  rewriteInventsFacts,
} from "./guard.ts";
import { handleLlmRun, readStatus } from "./http.ts";
import { createFileLock, createMemoryLock, createRedisLock, LOCK_STALE_MS } from "./lock.ts";
import { createMemoryKv } from "./kv.ts";
import { applyLlmEdits, clampLead, pagesWithLlm } from "./merge.ts";
import { SYSTEM_PROMPT } from "./prompt.ts";
import { writeJson } from "./disk.ts";
import {
  emptySnapshot,
  createMemoryResults,
  createResultsStore,
  type LlmSnapshot,
  type StoredItem,
} from "./results.ts";
import {
  closeIds,
  requestsForFullCoverage,
  runLlmCycle,
  type CycleDeps,
  type CycleReport,
} from "./run.ts";
import { tooSimilar } from "./overlap.ts";
import { parseModelContent } from "./schema.ts";
import { moscowDay } from "./time.ts";

const NOW = Date.parse("2026-12-07T09:30:00.000Z");
const BEFORE_MIDNIGHT = Date.parse("2026-12-07T20:30:00.000Z");
const AFTER_MIDNIGHT = Date.parse("2026-12-07T21:30:00.000Z");

function config(partial: Partial<LlmConfig> = {}): LlmConfig {
  return {
    enabled: true,
    apiKey: "test-key",
    baseUrl: "https://api.deepseek.com",
    model: "deepseek-chat",
    cronToken: "cron-secret",
    intervalMs: 30 * 60 * 1000,
    dailyBudget: 50,
    batchSize: 8,
    maxInputChars: 12_000,
    resultTtlMs: 7 * 24 * 60 * 60 * 1000,
    ...partial,
  };
}

function item(partial: Partial<CityItem> & Pick<CityItem, "id" | "at" | "text">): CityItem {
  return {
    url: `https://t.me/kraftyou/${partial.id}`,
    source: "kraftyou",
    sourceTitle: "Крафт",
    image: "https://cdn.example/photo.jpg",
    forwardedFrom: null,
    kind: "news",
    title: partial.text.slice(0, 80),
    lead: partial.text,
    fingerprint: partial.id,
    alsoReported: [],
    dedup: { clusterId: partial.id, stage: "none", score: 1, borderline: false },
    ...partial,
  };
}

function outage(url: string, partial: Partial<DigestOutage> = {}): DigestOutage {
  return {
    type: "water",
    dates: ["2026-12-08"],
    timeFrom: "09:00",
    timeTo: "13:00",
    places: ["улица Чкалова"],
    title: "Воду отключат",
    source: "kraftyou",
    url,
    alsoReported: [],
    dedup: { clusterId: url, stage: "none", score: 1, borderline: false },
    ...partial,
  };
}

function digest(items: CityItem[], extra: Partial<CityDigest> = {}): CityDigest {
  return {
    updatedAt: "2026-12-07T09:30:00.000Z",
    dropped: 0,
    sources: [{ id: "kraftyou", title: "Крафт", ok: true }],
    items,
    slots: {
      water: { state: "no", line: "Свежих сообщений о воде нет" },
      power: { state: "no", line: "Свежих сообщений о свете нет" },
      road: { state: "no", line: "Свежих сообщений о дорогах нет" },
    },
    events: [],
    outages: [],
    afisha: [],
    dedupStats: {
      before: items.length,
      after: items.length,
      clusters: 0,
      borderline: 0,
      stages: { exact: 0, fact: 0, fuzzy: 0 },
      outagesBefore: 0,
      outagesAfter: 0,
      afishaBefore: 0,
      afishaAfter: 0,
      examples: [],
      borderlineExamples: [],
    },
    ...extra,
  };
}

function modelItem(id: string, partial: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    headline: "Короткий заголовок",
    lead: "Во дворе снова тихо.",
    category: "news",
    verdict: "publish",
    reason: null,
    ...partial,
  };
}

function chat(content: unknown, status = 200): Response {
  const text = typeof content === "string" ? content : JSON.stringify(content);
  return new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), {
    status,
    headers: { "content-type": "application/json" },
  });
}

type Call = { url: string; auth: string; body: string };

function recordingFetch(handler: (call: Call, index: number) => Response): {
  fetchImpl: FetchLike;
  calls: Call[];
} {
  const calls: Call[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    const headers = new Headers(init?.headers);
    const call = { url, auth: headers.get("authorization") ?? "", body: String(init?.body ?? "") };
    calls.push(call);
    return handler(call, calls.length - 1);
  };
  return { fetchImpl, calls };
}

function withTriage(fetchImpl: FetchLike): FetchLike {
  return async (url, init) => {
    try {
      const body = JSON.parse(String(init?.body ?? "")) as { messages?: { content?: string }[] };
      const payload = JSON.parse(body.messages?.[1]?.content ?? "{}") as { step?: string };
      if (payload.step === "triage") return chat({ decision: "keep", section: "news", reason: null });
    } catch {
      // Дальше отвечает сам тест.
    }
    return fetchImpl(url, init);
  };
}

function deps(partial: Partial<CycleDeps> & Pick<CycleDeps, "digest" | "fetchImpl">): CycleDeps {
  partial = { ...partial, fetchImpl: withTriage(partial.fetchImpl) };
  return {
    now: NOW,
    config: config(),
    budget: createMemoryBudget({ day: "2026-12-07", used: 0, lastRunAt: null }),
    results: createMemoryResults(),
    lock: createMemoryLock(),
    usePeek: false,
    peek: () => null,
    load: async () => null,
    log: () => {},
    applyFreshness: false,
    ...partial,
  };
}

function stored(partial: Partial<StoredItem> & Pick<StoredItem, "id">): StoredItem {
  return {
    savedAt: NOW,
    headline: "Короткий заголовок",
    lead: "Во дворе снова тихо.",
    body: null,
    category: "news",
    verdict: "publish",
    reason: null,
    fallback: "ok",
    guardVersion: GUARD_VERSION,
    sourceChars: 0,
    attempts: 0,
    lastError: null,
    ...partial,
  };
}

test("moscow day rolls at midnight in Europe/Moscow", () => {
  assert.equal(moscowDay(BEFORE_MIDNIGHT), "2026-12-07");
  assert.equal(moscowDay(AFTER_MIDNIGHT), "2026-12-08");
});

test("disabled without a key: no calls and pages stay raw", async () => {
  const off = readLlmConfig({});
  assert.equal(off.enabled, false);
  assert.equal(off.baseUrl, "https://api.deepseek.com");
  assert.equal(off.model, "deepseek-flash");
  assert.equal(off.dailyBudget, 50);
  assert.equal(off.batchSize, 8);
  assert.equal(off.intervalMs, 30 * 60 * 1000);

  const named = readLlmConfig({
    DEEPSEEK_API_KEY: "k",
    DEEPSEEK_BASE_URL: "https://api.deepseek.com/",
    DEEPSEEK_MODEL: "deepseek-reasoner",
  });
  assert.equal(named.enabled, true);
  assert.equal(named.baseUrl, "https://api.deepseek.com");
  assert.equal(named.model, "deepseek-reasoner");

  const post = item({
    id: "raw",
    at: "2026-12-07T08:00:00.000Z",
    text: "Во дворе на Чкалова починили фонарь у арки.",
    title: "Сырой заголовок",
    lead: "Сырой лид",
  });
  const source = digest([post]);
  let calls = 0;
  const report = await runLlmCycle(
    deps({
      digest: source,
      config: config({ enabled: false, apiKey: null }),
      fetchImpl: async () => {
        calls += 1;
        throw new Error("must not call");
      },
    }),
  );
  assert.equal(calls, 0);
  assert.equal(report.skipped, "disabled");
  assert.equal(report.requested, false);

  const raw = presentDigest(source, NOW, "live");
  const same = pagesWithLlm(source, emptySnapshot(), NOW, "live");
  assert.deepEqual(
    same.news.map((row) => [row.title, row.lead, row.text]),
    raw.news.map((row) => [row.title, row.lead, row.text]),
  );
});

test("batches newest items first and does not call when nothing is new", async () => {
  const posts = ["c", "a", "b"].map((id, index) =>
    item({
      id,
      at: new Date(Date.parse("2026-12-07T06:00:00.000Z") + index * 3600_000).toISOString(),
      text: `Сообщение ${id} про двор на Чкалова без новых чисел.`,
    }),
  );
  posts[0]!.at = "2026-12-07T10:00:00.000Z";
  posts[1]!.at = "2026-12-07T06:00:00.000Z";
  posts[2]!.at = "2026-12-07T08:00:00.000Z";
  const source = digest(posts);
  const seen: string[][] = [];
  const { fetchImpl, calls } = recordingFetch((call) => {
    const body = JSON.parse(call.body) as { messages: { content: string }[] };
    const payload = JSON.parse(body.messages[1]?.content ?? "{}") as { items: { id: string }[] };
    seen.push(payload.items.map((row) => row.id));
    return chat({
      items: payload.items.map((row) => modelItem(row.id, { headline: `Заголовок ${row.id}` })),
      clusters: [],
    });
  });
  const budget = createMemoryBudget({ day: "2026-12-07", used: 0, lastRunAt: null });
  const results = createMemoryResults();
  const shared = {
    digest: source,
    fetchImpl,
    budget,
    results,
    lock: createMemoryLock(),
    config: config({ batchSize: 2 }),
    now: NOW,
  };
  const first = await runLlmCycle(deps(shared));
  assert.equal(first.sent, 3);
  assert.equal(first.requested, true);
  assert.deepEqual(seen, [["c"], ["b"], ["a"]]);
  assert.equal(calls[0]?.url, "https://api.deepseek.com/chat/completions");
  assert.equal(calls[0]?.auth, "Bearer test-key");
  assert.match(calls[0]?.body ?? "", /"model":"deepseek-chat"/);

  const second = await runLlmCycle(deps(shared));
  assert.equal(second.requested, false);
  assert.equal(second.skipped, "idle");
  assert.equal(calls.length, 3);
});

test("daily budget stops calls and Moscow midnight resets the counter", async () => {
  const post = item({
    id: "budget",
    at: "2026-12-07T08:00:00.000Z",
    text: "Во дворе на Чкалова починили фонарь у арки.",
  });
  const source = digest([post]);
  let calls = 0;
  const fetchImpl: FetchLike = async () => {
    calls += 1;
    return chat({ items: [modelItem("budget")], clusters: [] });
  };
  const budget = createMemoryBudget({ day: "2026-12-07", used: 50, lastRunAt: null });
  const blocked = await runLlmCycle(
    deps({
      digest: source,
      fetchImpl,
      budget,
      now: BEFORE_MIDNIGHT,
      results: createMemoryResults(),
    }),
  );
  assert.equal(calls, 0);
  assert.equal(blocked.skipped, "budget");
  assert.equal(blocked.requestsUsedToday, 50);

  const opened = await runLlmCycle(
    deps({
      digest: source,
      fetchImpl,
      budget,
      now: AFTER_MIDNIGHT,
      results: createMemoryResults(),
    }),
  );
  assert.equal(calls, 1);
  assert.equal(opened.requested, true);
  assert.equal(opened.requestsUsedToday, 2);
  assert.equal(budget.read(AFTER_MIDNIGHT).day, "2026-12-08");
  assert.equal(budget.read(AFTER_MIDNIGHT).used, 2);
});

test("saved results survive a new store and are not sent again", async () => {
  const dir = mkdtempSync(join(tmpdir(), "llm-persist-"));
  const post = item({
    id: "keep",
    at: "2026-12-07T08:00:00.000Z",
    text: "Во дворе на Чкалова починили фонарь у арки.",
  });
  const source = digest([post]);
  let calls = 0;
  const fetchImpl: FetchLike = async () => {
    calls += 1;
    return chat({
      items: [modelItem("keep", { headline: "Фонарь на Чкалова снова горит" })],
      clusters: [],
    });
  };
  const firstResults = createResultsStore(join(dir, "llm-results.json"));
  const firstBudget = createBudgetStore(join(dir, "llm-budget.json"));
  await runLlmCycle(
    deps({ digest: source, fetchImpl, results: firstResults, budget: firstBudget, now: NOW }),
  );
  assert.equal(calls, 1);

  const again = await runLlmCycle(
    deps({
      digest: source,
      fetchImpl,
      results: createResultsStore(join(dir, "llm-results.json")),
      budget: createBudgetStore(join(dir, "llm-budget.json")),
      now: NOW,
    }),
  );
  assert.equal(calls, 1);
  assert.equal(again.requested, false);
  assert.equal(again.skipped, "idle");
  assert.equal(again.requestsUsedToday, 2);
});

test("a held lock skips the run and two overlapping runs share one request", async () => {
  const post = item({
    id: "lock",
    at: "2026-12-07T08:00:00.000Z",
    text: "Во дворе на Чкалова починили фонарь у арки.",
  });
  const source = digest([post]);
  const held = createMemoryLock();
  assert.equal(held.tryAcquire(NOW), true);
  let calls = 0;
  const blocked = await runLlmCycle(
    deps({
      digest: source,
      lock: held,
      fetchImpl: async () => {
        calls += 1;
        return chat({ items: [], clusters: [] });
      },
    }),
  );
  assert.equal(blocked.skipped, "locked");
  assert.equal(calls, 0);
  held.release();

  const dir = mkdtempSync(join(tmpdir(), "llm-lock-"));
  const file = join(dir, "llm-lock.json");
  const first = createFileLock(file);
  const second = createFileLock(file);
  assert.equal(first.tryAcquire(NOW), true);
  assert.equal(second.tryAcquire(NOW), false);
  first.release();
  assert.equal(second.tryAcquire(NOW + 1), true);
  second.release();
  writeJson(file, { token: "other", startedAt: NOW - LOCK_STALE_MS - 5_000 });
  assert.equal(createFileLock(file).tryAcquire(NOW), true);

  let slow = 0;
  const lock = createMemoryLock();
  const results = createMemoryResults();
  const budget = createMemoryBudget({ day: "2026-12-07", used: 0, lastRunAt: null });
  const fetchImpl: FetchLike = async () => {
    slow += 1;
    await new Promise((resolve) => setTimeout(resolve, 40));
    return chat({ items: [modelItem("lock")], clusters: [] });
  };
  const shared = deps({ digest: source, fetchImpl, lock, results, budget, now: NOW });
  const [left, right] = await Promise.all([runLlmCycle(shared), runLlmCycle(shared)]);
  assert.equal(slow, 1);
  assert.equal(left.sent, 1);
  assert.equal(right.sent, 1);
  assert.equal(left.requestsUsedToday, 2);
});

test("invalid JSON is retried once and then the raw text stays", async () => {
  const post = item({
    id: "bad",
    at: "2026-12-07T08:00:00.000Z",
    text: "Во дворе на Чкалова починили фонарь у арки.",
    title: "Сырой заголовок",
    lead: "Сырой лид",
  });
  const source = digest([post]);
  const { fetchImpl, calls } = recordingFetch(() => chat("это не json"));
  const results = createMemoryResults();
  const first = await runLlmCycle(deps({ digest: source, fetchImpl, results }));
  assert.equal(calls.length, 2);
  assert.equal(first.sent, 0);
  assert.equal(first.attempts, 3);
  const pages = pagesWithLlm(source, results.read(NOW), NOW);
  assert.equal(pages.news[0]?.title, "Сырой заголовок");
  assert.equal(pages.news[0]?.lead, "Сырой лид");

  assert.equal(results.read(NOW).items.bad?.attempts, 1);
  assert.equal(results.read(NOW).items.bad?.fallback, "invalid");

  const second = await runLlmCycle(deps({ digest: source, fetchImpl, results }));
  assert.equal(calls.length, 4);
  assert.equal(second.sent, 0);
  assert.equal(results.read(NOW).items.bad?.attempts, 2);
  const third = await runLlmCycle(deps({ digest: source, fetchImpl, results }));
  assert.equal(third.sent, 0);
  assert.equal(results.read(NOW).items.bad?.attempts, 3);
  const stopped = await runLlmCycle(deps({ digest: source, fetchImpl, results }));
  assert.equal(stopped.requested, false);
  assert.equal(stopped.skipped, "idle");
  assert.equal(pages.news[0]?.title, "Сырой заголовок");
});

test("a bad reply followed by a valid one is accepted on the single retry", async () => {
  const post = item({
    id: "retry",
    at: "2026-12-07T08:00:00.000Z",
    text: "Во дворе на Чкалова починили фонарь у арки.",
  });
  let n = 0;
  const report = await runLlmCycle(
    deps({
      digest: digest([post]),
      fetchImpl: async () => {
        n += 1;
        if (n === 1) return chat("{");
        return chat({
          items: [modelItem("retry", { headline: "Фонарь у арки снова горит" })],
          clusters: [],
        });
      },
    }),
  );
  assert.equal(n, 2);
  assert.equal(report.sent, 1);
  assert.equal(report.requestsUsedToday, 3);
});

test("invented numbers and a new month drop the rewrite", async () => {
  assert.equal(rewriteInventsFacts("с 9:00 до 13:00", "с 9:00 до 13:00"), false);
  assert.equal(rewriteInventsFacts("7 декабря", "7 января"), true);
  assert.equal(rewriteInventsFacts("фонарь", "счёт 5000"), true);

  const clean = item({
    id: "clean",
    at: "2026-12-07T07:00:00.000Z",
    text: "Во дворе на Чкалова 8 декабря с 9:00 до 13:00 не будет воды.",
    title: "Сырой чистый",
  });
  const dirty = item({
    id: "dirty",
    at: "2026-12-07T08:00:00.000Z",
    text: "Во дворе на Чкалова починили фонарь у арки.",
    title: "Сырой фонарь",
    lead: "Сырой лид фонаря",
  });
  const water = outage(clean.url);
  const source = digest([dirty, clean], { outages: [water] });
  const results = createMemoryResults();
  await runLlmCycle(
    deps({
      digest: source,
      results,
      fetchImpl: async () =>
        chat({
          items: [
            modelItem("clean", {
              headline: "Воды не будет 8 декабря",
              lead: "На Чкалова отключение с 9:00 до 13:00.",
              category: "жкх",
            }),
            modelItem("dirty", {
              headline: "Фонарь починили за 5000 рублей",
              lead: "Работы прошли 7 января.",
            }),
          ],
          clusters: [],
        }),
    }),
  );
  const pages = pagesWithLlm(source, results.read(NOW), NOW);
  const kept = pages.news.find((row) => row.id === "clean");
  const dropped = pages.news.find((row) => row.id === "dirty");
  assert.equal(kept?.title, "Воды не будет 8 декабря");
  assert.equal(kept?.section, "zhkh");
  assert.equal(kept?.text, clean.text);
  assert.equal(dropped?.title, "Сырой фонарь");
  assert.equal(dropped?.lead, "Сырой лид фонаря");
  assert.equal(pages.outages[0]?.place, "улица Чкалова");
  assert.equal(pages.outages[0]?.time, "9:00–13:00");
  assert.equal(
    pages.news.find((row) => row.id === "clean")?.image,
    "https://cdn.example/photo.jpg",
  );
});

test("moderation hides a post and the public status does not show its text", async () => {
  const hidden = item({
    id: "away",
    at: "2026-12-07T08:00:00.000Z",
    text: "В Покровске Донецкой области перекрыли дорогу у вокзала.",
    title: "Чужой город",
    lead: "Текст, которого не должно быть на сайте",
    url: "https://t.me/kraftyou/away",
  });
  const local = item({
    id: "home",
    at: "2026-12-07T07:00:00.000Z",
    text: "Во дворе на Чкалова починили фонарь у арки.",
    title: "Местный фонарь",
  });
  const logs: string[] = [];
  const results = createMemoryResults();
  const report = await runLlmCycle(
    deps({
      digest: digest([hidden, local], {
        outages: [outage(hidden.url)],
        slots: {
          water: { state: "yes", line: hidden.text, url: hidden.url },
          power: { state: "no", line: "Свежих сообщений о свете нет" },
          road: { state: "no", line: "Свежих сообщений о дорогах нет" },
        },
      }),
      results,
      log: (row) => logs.push(JSON.stringify(row)),
      fetchImpl: async () =>
        chat({
          items: [
            modelItem("away", {
              headline: "Перекрыли дорогу",
              lead: "Секретная подробность про вокзал.",
              verdict: "hide",
              reason: "other_town",
            }),
            modelItem("home", { headline: "Фонарь на Чкалова" }),
          ],
          clusters: [],
        }),
    }),
  );
  const pages = pagesWithLlm(
    digest([hidden, local], {
      outages: [outage(hidden.url)],
      slots: {
        water: { state: "yes", line: hidden.text, url: hidden.url },
        power: { state: "no", line: "Свежих сообщений о свете нет" },
        road: { state: "no", line: "Свежих сообщений о дорогах нет" },
      },
    }),
    results.read(NOW),
    NOW,
  );
  assert.equal(
    pages.news.some((row) => row.title.includes("Чужой") || row.lead.includes("не должно")),
    false,
  );
  assert.equal(
    pages.news.some((row) => row.id === "home"),
    true,
  );
  assert.equal(pages.outages.length, 0);
  assert.equal(pages.slots.water.state, "no");
  assert.match(logs.join("\n"), /"id":"away"/);
  assert.match(logs.join("\n"), /other_town/);
  assert.equal(logs.join("\n").includes("test-key"), false);
  assert.equal(logs.join("\n").includes("Секретная подробность"), false);
  assert.equal(logs.join("\n").includes("вокзал"), false);
  assert.equal(report.hidden[0]?.reason, "other_town");

  const status = await readStatus(NOW, {
    budget: createMemoryBudget({ day: "2026-12-07", used: 1, lastRunAt: null }),
    results,
    peek: () => digest([hidden, local]),
  });
  assert.equal(status.hidden, 1);
  assert.equal(status.pending, 0);
  assert.equal(status.model, readLlmConfig().model);
  assert.equal(JSON.stringify(status).includes("test-key"), false);
  assert.equal("apiKey" in status, false);
  assert.equal(JSON.stringify(status).includes("Чужой город"), false);
  assert.equal(JSON.stringify(status).includes("вокзал"), false);

  const criticism = parseModelContent(
    JSON.stringify({
      items: [modelItem("x", { verdict: "hide", reason: "критика власти" })],
      clusters: [],
    }),
  );
  assert.deepEqual(criticism?.rejectedIds, ["x"]);
  assert.equal(criticism?.items.length, 0);
});

test("a borderline cluster splits when the model says the stories differ", async () => {
  const road: CityMember = {
    id: "road",
    at: "2026-12-07T08:00:00.000Z",
    text: "У Московских ворот продолжается ремонт пешеходной дорожки.",
    url: "https://t.me/kraftyou/road",
    source: "kraftyou",
    sourceTitle: "Крафт",
    image: null,
    forwardedFrom: null,
    kind: "news",
    title: "Ремонт дорожки",
    lead: "Ремонт у ворот",
    fingerprint: "road",
    outages: [],
    afisha: [],
  };
  const school: CityMember = {
    id: "school",
    at: "2026-12-07T09:00:00.000Z",
    text: "В школе номер 1 прошёл урок безопасности для младших классов.",
    url: "https://t.me/riamo/school",
    source: "riamo",
    sourceTitle: "РИАМО",
    image: null,
    forwardedFrom: null,
    kind: "news",
    title: "Урок в школе",
    lead: "Урок безопасности",
    fingerprint: "school",
    outages: [],
    afisha: [],
  };
  const merged = item({
    id: "road",
    at: road.at,
    text: road.text,
    title: road.title,
    lead: road.lead,
    url: road.url,
    alsoReported: [
      { source: "РИАМО", url: school.url, title: school.title, publishedAt: school.at },
    ],
    dedup: { clusterId: "fuzzy-gates", stage: "fuzzy", score: 0.5, borderline: true },
    members: [road, school],
  });
  let asked = "";
  const results = createMemoryResults();
  await runLlmCycle(
    deps({
      digest: digest([merged]),
      results,
      fetchImpl: async (_url, init) => {
        asked = String(init?.body ?? "");
        return chat({
          items: [modelItem("road", { headline: "Дорожку у ворот ремонтируют" })],
          clusters: [{ clusterId: "fuzzy-gates", sameStory: false }],
        });
      },
    }),
  );
  assert.match(asked, /fuzzy-gates/);
  assert.match(asked, /урок безопасности/);
  const pages = pagesWithLlm(digest([merged]), results.read(NOW), NOW);
  const titles = pages.news.map((row) => row.title).sort();
  assert.deepEqual(titles, ["Дорожку у ворот ремонтируют", "Урок в школе"]);
  assert.equal(
    pages.news.every((row) => row.also === ""),
    true,
  );

  const kept: LlmSnapshot = {
    items: { road: stored({ id: "road", headline: "Дорожку у ворот ремонтируют" }) },
    clusters: { "fuzzy-gates": { clusterId: "fuzzy-gates", sameStory: true, savedAt: NOW } },
  };
  const together = pagesWithLlm(digest([merged]), kept, NOW);
  assert.equal(together.news.length, 1);
  assert.match(together.news[0]?.also ?? "", /РИАМО/);
});

test("edits merge into pages while regex fields and the photo stay", async () => {
  const post = item({
    id: "page",
    at: "2026-12-07T08:00:00.000Z",
    text: "Во дворе на Чкалова 8 декабря с 9:00 до 13:00 не будет воды.",
    title: "Длинный сырой заголовок про отключение воды на Чкалова",
    lead: "Сырой лид целиком повторяет источник и не должен остаться.",
  });
  const source = digest([post], { outages: [outage(post.url)] });
  const snapshot: LlmSnapshot = {
    items: {
      page: stored({
        id: "page",
        headline: "Воды не будет на Чкалова",
        lead: "8 декабря с 9:00 до 13:00 воды не будет.",
        category: "жкх",
      }),
    },
    clusters: {},
  };
  const pages = pagesWithLlm(source, snapshot, NOW);
  assert.equal(pages.news[0]?.title, "Воды не будет на Чкалова");
  assert.equal(pages.news[0]?.lead, "8 декабря с 9:00 до 13:00 воды не будет.");
  assert.equal(pages.news[0]?.text, post.text);
  assert.equal(pages.news[0]?.image, "https://cdn.example/photo.jpg");
  assert.equal(pages.news[0]?.section, "zhkh");
  assert.equal(pages.notices[0]?.id, "page");
  assert.equal(pages.outages[0]?.place, "улица Чкалова");
  assert.equal(pages.outages[0]?.time, "9:00–13:00");
  assert.equal(pages.origin, "live");
});

test("the cron endpoint rejects a missing token and does not run", async () => {
  let ran = 0;
  const request = (authorization?: string) =>
    new Request("https://example.test/api/llm/run", {
      method: "POST",
      headers: authorization ? { authorization } : {},
    });
  const denied = await handleLlmRun(request(), {
    token: "cron-secret",
    run: async () => {
      ran += 1;
      return {} as CycleReport;
    },
  });
  assert.equal(denied.status, 401);
  const wrong = await handleLlmRun(request("Bearer other"), {
    token: "cron-secret",
    run: async () => {
      ran += 1;
      return {} as CycleReport;
    },
  });
  assert.equal(wrong.status, 401);
  const open = await handleLlmRun(request("Bearer cron-secret"), {
    token: null,
    run: async () => {
      ran += 1;
      return {} as CycleReport;
    },
  });
  assert.equal(open.status, 401);
  assert.equal(ran, 0);
  const report: CycleReport = {
    enabled: true,
    requested: true,
    sent: 1,
    attempts: 1,
    requestsUsedToday: 1,
    dailyBudget: 50,
    pending: 0,
    skipped: null,
    hidden: [{ id: "away", reason: "spam" }],
    error: null,
  };
  const allowed = await handleLlmRun(request("Bearer cron-secret"), {
    token: "cron-secret",
    run: async () => report,
  });
  assert.equal(allowed.status, 200);
  const body = (await allowed.json()) as { hidden: { id: string; reason: string }[]; sent: number };
  assert.equal(body.sent, 1);
  assert.equal(body.hidden[0]?.reason, "spam");
  assert.equal(JSON.stringify(body).includes("test-key"), false);
});

test("two processes cannot hold the file lock at the same time", async () => {
  const dir = mkdtempSync(join(tmpdir(), "llm-lock-race-"));
  const file = join(dir, "llm-lock.json");
  const lockModule = fileURLToPath(new URL("./lock.ts", import.meta.url));
  const script = `
    import { createFileLock } from ${JSON.stringify(lockModule)};
    const lock = createFileLock(${JSON.stringify(file)});
    const ok = lock.tryAcquire(${NOW});
    if (!ok) process.exit(2);
    await new Promise((resolve) => setTimeout(resolve, 800));
    lock.release();
    process.exit(0);
  `;
  const run = () =>
    new Promise<number>((resolve, reject) => {
      const child = spawn(
        process.execPath,
        ["--experimental-strip-types", "--input-type=module", "-e", script],
        { stdio: ["ignore", "pipe", "pipe"] },
      );
      let err = "";
      child.stderr.on("data", (chunk) => {
        err += String(chunk);
      });
      child.on("error", reject);
      child.on("exit", (code) => {
        if (code === 0 || code === 2) resolve(code ?? 1);
        else reject(new Error(err || `exit ${code}`));
      });
    });
  const [left, right] = await Promise.all([run(), run()]);
  assert.deepEqual([left, right].sort(), [0, 2]);
  const third = createFileLock(file);
  assert.equal(third.tryAcquire(NOW + 60_000), true);
  third.release();
});

test("two redis locks let only one runner through until the key expires", async () => {
  let clock = 1_000;
  const kv = createMemoryKv(() => clock);
  const first = createRedisLock(kv, "llm", "runner-a");
  const second = createRedisLock(kv, "llm", "runner-b");
  assert.equal(await first.tryAcquire(clock), true);
  assert.equal(await second.tryAcquire(clock), false);
  clock += LOCK_STALE_MS + 5;
  assert.equal(await second.tryAcquire(clock), true);
  await first.release();
  assert.equal(await kv.get("krasno:llm:lock"), "runner-b");
  await second.release();
  assert.equal(await kv.get("krasno:llm:lock"), null);
});

test("redis budget keeps the counter for the Moscow day", async () => {
  const kv = createMemoryKv();
  const store = createRedisBudget(kv);
  await store.write({ day: "2026-12-07", used: 4, lastRunAt: "2026-12-07T09:00:00.000Z" });
  const same = await store.read(NOW);
  assert.equal(same.used, 4);
  assert.equal(same.day, "2026-12-07");
  const next = await store.read(AFTER_MIDNIGHT);
  assert.equal(next.day, "2026-12-08");
  assert.equal(next.used, 0);
});

test("a broken cache directory still keeps the result in memory", () => {
  const dir = mkdtempSync(join(tmpdir(), "llm-ro-"));
  const blocker = join(dir, "not-dir");
  writeFileSync(blocker, "x");
  const store = createResultsStore(join(blocker, "llm-results.json"));
  store.write({
    items: { keep: stored({ id: "keep" }) },
    clusters: {},
  });
  assert.equal(store.read(NOW).items.keep?.headline, "Короткий заголовок");
});

test("a pass loads the digest when nothing is cached yet", async () => {
  const post = item({
    id: "boot",
    at: "2026-12-07T08:00:00.000Z",
    text: "Во дворе на Чкалова починили фонарь у арки.",
    title: "Сырой заголовок",
    lead: "Сырой лид",
  });
  let loads = 0;
  const results = createMemoryResults();
  const report = await runLlmCycle({
    now: NOW,
    config: config(),
    fetchImpl: withTriage(async () =>
      chat({
        items: [modelItem("boot", { headline: "Фонарь у арки снова горит" })],
        clusters: [],
      }),
    ),
    budget: createMemoryBudget({ day: "2026-12-07", used: 0, lastRunAt: null }),
    results,
    lock: createMemoryLock(),
    peek: () => null,
    load: async () => {
      loads += 1;
      return digest([post]);
    },
    log: () => {},
  });
  assert.equal(loads, 1);
  assert.equal(report.sent, 1);
  assert.equal(report.requestsUsedToday, 2);
  assert.equal(report.pending, 0);
  const pages = pagesWithLlm(digest([post]), results.read(NOW), NOW);
  assert.equal(pages.news[0]?.title, "Фонарь у арки снова горит");
});

test("a fresh digest cache is reused and sources are not fetched again", async () => {
  const dir = mkdtempSync(join(tmpdir(), "digest-cache-"));
  const file = join(dir, "city-digest.json");
  const post = item({
    id: "cached",
    at: "2026-12-07T08:00:00.000Z",
    text: "Во дворе на Чкалова починили фонарь у арки.",
    title: "Сырой заголовок",
  });
  writeFileSync(file, JSON.stringify({ at: Date.now(), data: digest([post]) }));
  const previous = process.env.CITY_DIGEST_CACHE;
  process.env.CITY_DIGEST_CACHE = file;
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    throw new Error("source fetch");
  }) as typeof fetch;
  try {
    const first = await ensureCachedDigest();
    const second = await ensureCachedDigest();
    assert.equal(calls, 0);
    assert.equal(first?.items[0]?.title, "Сырой заголовок");
    assert.equal(second?.items[0]?.id, "cached");
  } finally {
    globalThis.fetch = realFetch;
    if (previous === undefined) delete process.env.CITY_DIGEST_CACHE;
    else process.env.CITY_DIGEST_CACHE = previous;
  }
});

async function loadCopy<T>(specifier: string): Promise<T> {
  return (await import(specifier)) as T;
}

test("duplicated modules share the budget, the edits and lastRunAt", async () => {
  const left = await import("./disk.ts");
  const right = await loadCopy<typeof left>("./disk.ts?instance=disk-copy");
  assert.notEqual(left.createPersistentStore, right.createPersistentStore);

  const dir = mkdtempSync(join(tmpdir(), "llm-copies-"));
  const budgetFile = join(dir, "llm-budget.json");
  const parseBudget = (value: unknown) => {
    if (!value || typeof value !== "object") return null;
    const body = value as { day?: unknown; used?: unknown; lastRunAt?: unknown };
    if (typeof body.day !== "string" || typeof body.used !== "number") return null;
    return {
      day: body.day,
      used: body.used,
      lastRunAt: typeof body.lastRunAt === "string" ? body.lastRunAt : null,
    };
  };
  const reader = left.createPersistentStore({
    name: "llm-budget.json",
    file: budgetFile,
    fallback: { day: "", used: 0, lastRunAt: null as string | null },
    parse: parseBudget,
  });
  assert.equal(reader.read().used, 0);
  const writer = right.createPersistentStore({
    name: "llm-budget.json",
    file: budgetFile,
    fallback: { day: "", used: 0, lastRunAt: null as string | null },
    parse: parseBudget,
  });
  writer.write({ day: "2026-12-07", used: 1, lastRunAt: "2026-12-07T09:31:00.000Z" });
  assert.equal(reader.read().used, 1);
  assert.equal(reader.read().lastRunAt, "2026-12-07T09:31:00.000Z");

  const previousCache = process.env.LLM_CACHE_DIR;
  process.env.LLM_CACHE_DIR = dir;
  try {
    const budgetA = await import("./budget.ts");
    const budgetB = await loadCopy<typeof budgetA>("./budget.ts?instance=budget-copy");
    assert.notEqual(budgetA.budgetStore, budgetB.budgetStore);
    assert.equal(budgetA.budgetStore(), budgetB.budgetStore());
    const resultsA = await import("./results.ts");
    const resultsB = await loadCopy<typeof resultsA>("./results.ts?instance=results-copy");
    assert.equal(resultsA.resultsStore(), resultsB.resultsStore());
    resultsA.resultsStore().write({
      items: { keep: stored({ id: "keep", headline: "Фонарь у арки снова горит" }) },
      clusters: {},
    });
    const seen = await Promise.resolve(resultsB.resultsStore().read(NOW));
    assert.equal(seen.items.keep?.headline, "Фонарь у арки снова горит");
  } finally {
    if (previousCache === undefined) delete process.env.LLM_CACHE_DIR;
    else process.env.LLM_CACHE_DIR = previousCache;
  }
});

test("a primed store sees a write from another process", async () => {
  const dir = mkdtempSync(join(tmpdir(), "llm-proc-"));
  const budgetFile = join(dir, "llm-budget.json");
  const resultsFile = join(dir, "llm-results.json");
  const budget = createBudgetStore(budgetFile);
  const results = createResultsStore(resultsFile);
  assert.equal(budget.read(NOW).used, 0);
  assert.equal(budget.read(NOW).lastRunAt, null);
  assert.equal(results.read(NOW).items.keep, undefined);

  const budgetModule = fileURLToPath(new URL("./budget.ts", import.meta.url));
  const resultsModule = fileURLToPath(new URL("./results.ts", import.meta.url));
  const script = `
    import { createBudgetStore } from ${JSON.stringify(budgetModule)};
    import { createResultsStore } from ${JSON.stringify(resultsModule)};
    createBudgetStore(${JSON.stringify(budgetFile)}).write({
      day: "2026-12-07",
      used: 4,
      lastRunAt: "2026-12-07T09:40:00.000Z",
    });
    createResultsStore(${JSON.stringify(resultsFile)}).write({
      items: {
        keep: {
          id: "keep",
          savedAt: ${NOW},
          headline: "Фонарь у арки снова горит",
          lead: "Во дворе снова тихо.",
          category: "news",
          verdict: "publish",
          reason: null,
          fallback: "ok",
        },
      },
      clusters: {},
    });
  `;
  await new Promise<void>((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ["--experimental-strip-types", "--input-type=module", "-e", script],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let err = "";
    child.stderr.on("data", (chunk) => {
      err += String(chunk);
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(err || `exit ${code}`));
    });
  });

  assert.equal(budget.read(NOW).used, 4);
  assert.equal(budget.read(NOW).lastRunAt, "2026-12-07T09:40:00.000Z");
  const snapshot = results.read(NOW);
  assert.equal(snapshot.items.keep?.headline, "Фонарь у арки снова горит");
  const kept = item({
    id: "keep",
    at: "2026-12-07T08:00:00.000Z",
    text: "Во дворе на Чкалова починили фонарь у арки.",
    title: "Сырой заголовок",
    lead: "Сырой лид",
  });
  const waiting = item({
    id: "wait",
    at: "2026-12-07T11:00:00.000Z",
    text: "Во дворе на Чкалова починили фонарь у арки.",
    title: "Ещё сырой",
    lead: "Ещё лид",
  });
  const pages = pagesWithLlm(digest([kept, waiting]), snapshot, NOW);
  assert.equal(pages.news.find((row) => row.id === "keep")?.title, "Фонарь у арки снова горит");
  assert.equal(pages.news.find((row) => row.id === "wait")?.title, "Ещё сырой");
  assert.equal(pages.news.find((row) => row.id === "wait")?.lead, "Ещё лид");
});

const DISCO =
  "🪩 «Зимнее диско» — новогодний концерт в ДК им. В. И. Ленина\n\n19 декабря в 17:00 приглашаем вас на новогодний отчётный концерт творческих коллективов Дома культуры!\n\nНа одной сцене встретятся самые юные артисты и взрослые коллективы. Приходите всей семьёй.\n\n📅 19 декабря в 17:00\n📍 ДК им. В. И. Ленина, Красноармейск\n🎟 Старт продаж билетов — 7 декабря в 18:00";

const CINEMA =
  "Премьера. С 5 декабря в кинозале городского Дворца культуры стартует показ фильма «Очень сказочные дела». Сеансы 5 декабря в 20:00 и 6 декабря в 18:30. Кинозал ГДК, ул. Академика Янгеля, д. 33.";

const BANNY =
  "Первый день зимы в Лесопарке «Банный лес» получился по-настоящему волшебным — ведь именно в этот день зажглась главная Новогодняя красавица нашего лесопарка! Детвора вместе с Дедом Морозом зажгли огни на ёлке. На веранде гостей ждал спектакль «Тайна Волшебной ёлки». Ребята писали письма на мастер-классе «Волшебная почта».";

const POSTED = "2026-12-02T10:00:00.000Z";
const BEFORE_CINEMA = Date.parse("2026-12-03T09:00:00.000Z");

test("sentence splits keep Russian abbreviations and initials intact", () => {
  const lead = clampLead(
    "19 декабря в 17:00 в ДК им. В. И. Ленина пройдёт концерт «Зимнее диско». На сцене встретятся юные и взрослые коллективы. Приходите всей семьёй. Билеты уже в продаже.",
  );
  assert.match(lead, /Ленина/);
  assert.equal(lead.includes("ДК им. В. И."), true);
  assert.equal(lead.endsWith("В. И."), false);
  assert.equal(lead.includes("Билеты уже"), false);

  const address = splitSentences(
    "Концерт пройдёт по адресу: г. Красноармейск, ул. Ленина, д. 5, стр. 2. Начало в 17:00.",
  );
  assert.equal(address.length, 2);
  assert.match(address[0] ?? "", /ул\. Ленина, д\. 5, стр\. 2/);

  const initials = splitSentences("В. И. Ленин открыл дом культуры. Дальше была программа.");
  assert.equal(initials.length, 2);
  assert.match(initials[0] ?? "", /Ленин открыл/);

  const pronoun = splitSentences("Это я. Дальше обычный рассказ про двор.");
  assert.equal(pronoun.length, 2);
  assert.equal(pronoun[0], "Это я.");
});

test("a cut-off rewrite is rejected and a finished short sentence is kept", () => {
  assert.equal(rewriteCutsOff(DISCO, "19 декабря в 17:00 ДК им. В. И."), true);
  assert.equal(rewriteCutsOff(DISCO, "Концерт в ДК им."), true);
  assert.equal(rewriteCutsOff("Концерт в ДК им. В. И. Ленина", "ДК им. В. И."), true);
  assert.equal(
    rewriteCutsOff(
      DISCO,
      "19 декабря в 17:00 в ДК им. В. И. Ленина пройдёт концерт «Зимнее диско».",
    ),
    false,
  );
  assert.equal(rewriteCutsOff(DISCO, "Зимний концерт"), true);
  assert.equal(rewriteCutsOff("Концерт в ДК им. В. И. Ленина", "Зимнее диско"), false);
  assert.match(SYSTEM_PROMPT, /афиша/);
  assert.match(SYSTEM_PROMPT, /будущ/);
  assert.match(SYSTEM_PROMPT, /кино/);
});

test("afisha moves follow regex dates, and the Banny les report stays news", () => {
  assert.equal(classify(DISCO), "afisha");
  assert.equal(hasUpcomingEventDate(DISCO, POSTED, NOW), true);
  assert.equal(categoryChangeAllowed("news", "афиша", DISCO, POSTED, NOW), true);
  assert.equal(categoryChangeAllowed("afisha", "news", DISCO, POSTED, NOW), true);

  assert.equal(classify(CINEMA), "news");
  assert.equal(hasUpcomingEventDate(CINEMA, POSTED, NOW), false);
  assert.equal(categoryChangeAllowed("news", "афиша", CINEMA, POSTED, NOW), false);
  assert.equal(hasUpcomingEventDate(CINEMA, POSTED, BEFORE_CINEMA), true);
  assert.equal(categoryChangeAllowed("news", "афиша", CINEMA, POSTED, BEFORE_CINEMA), true);

  assert.equal(classify(BANNY), "afisha");
  assert.equal(hasUpcomingEventDate(BANNY, POSTED, NOW), false);
  assert.equal(categoryChangeAllowed("afisha", "news", BANNY, POSTED, NOW), true);
  assert.equal(categoryChangeAllowed("news", "жкх", "Воды не будет 8 декабря.", POSTED, NOW), true);

  const report = item({
    id: "banny",
    at: POSTED,
    text: BANNY,
    kind: "afisha",
    title: "Ёлка в Банном лесу",
    lead: "Сырой отчёт о зажжении ёлки в Банном лесу.",
  });
  const pages = pagesWithLlm(
    digest([report]),
    {
      items: {
        banny: stored({
          id: "banny",
          guardVersion: 0,
          headline: "В Банном лесу зажгли ёлку",
          lead: "Первый день зимы в лесопарке зажгли главную ёлку, дети смотрели спектакль.",
          category: "news",
        }),
      },
      clusters: {},
    },
    NOW,
  );
  assert.equal(pages.news[0]?.section, "news");
  assert.equal(pages.news[0]?.title, "В Банном лесу зажгли ёлку");
});

test("a stored cut-off lead is dropped on read and an old guard version is sent again", async () => {
  const post = item({
    id: "disco",
    at: POSTED,
    text: DISCO,
    kind: "news",
    title: "Сырой заголовок диско",
    lead: "Сырой лид диско про концерт 19 декабря.",
  });
  const dir = mkdtempSync(join(tmpdir(), "llm-stale-"));
  const file = join(dir, "llm-results.json");
  writeFileSync(
    file,
    JSON.stringify({
      items: {
        disco: {
          id: "disco",
          savedAt: NOW,
          headline: "Зимнее диско",
          lead: "19 декабря в 17:00 ДК им. В. И.",
          category: "афиша",
          verdict: "publish",
          reason: null,
          fallback: "ok",
        },
        titled: {
          id: "titled",
          savedAt: NOW,
          headline: "ДК им. В. И.",
          lead: "19 декабря в 17:00 в ДК им. В. И. Ленина пройдёт концерт.",
          category: "афиша",
          verdict: "publish",
          reason: null,
          fallback: "ok",
        },
      },
      clusters: {},
    }),
  );
  const snapshot = createResultsStore(file).read(NOW);
  assert.equal(snapshot.items.disco?.guardVersion, 0);
  const discoPages = pagesWithLlm(digest([post]), snapshot, NOW);
  const disco = discoPages.news.find((row) => row.id === "disco");
  assert.equal(disco?.lead, "Сырой лид диско про концерт 19 декабря.");
  assert.equal(disco?.title, "Зимнее диско");
  assert.equal(disco?.section, "afisha");

  const titled = item({
    id: "titled",
    at: POSTED,
    text: DISCO,
    title: "Сырой заголовок с Лениным",
    lead: "Сырой лид",
  });
  const titledPages = pagesWithLlm(digest([titled]), snapshot, NOW);
  assert.equal(titledPages.news[0]?.title, "Сырой заголовок с Лениным");
  assert.match(titledPages.news[0]?.lead ?? "", /Ленина/);

  let calls = 0;
  const report = await runLlmCycle(
    deps({
      digest: digest([post, titled]),
      results: createResultsStore(file),
      fetchImpl: async () => {
        calls += 1;
        throw new Error("down");
      },
    }),
  );
  assert.equal(calls, 2);
  assert.equal(report.error, "network");
  assert.equal(report.sent, 0);
});

test("new edits keep a whole venue name and refuse a dateless afisha move", async () => {
  const disco = item({
    id: "disco",
    at: POSTED,
    text: DISCO,
    kind: "news",
    title: "Сырой заголовок диско",
    lead: "Сырой лид диско",
  });
  const cinema = item({
    id: "cinema",
    at: POSTED,
    text: CINEMA,
    kind: "news",
    title: "Сырой кинозаголовок",
    lead: "Сырой кинолид про сеансы 5 и 6 декабря.",
  });
  const forest = item({
    id: "banny",
    at: POSTED,
    text: BANNY,
    kind: "afisha",
    title: "Сырой отчёт",
    lead: "Сырой лид отчёта о ёлке.",
  });
  const results = createMemoryResults();
  let calls = 0;
  await runLlmCycle(
    deps({
      digest: digest([disco, cinema, forest]),
      results,
      fetchImpl: async () => {
        calls += 1;
        return chat({
          items: [
            modelItem("disco", {
              headline: "Зимнее диско",
              lead: "19 декабря в 17:00 в ДК им. В. И. Ленина пройдёт концерт. На сцене юные и взрослые коллективы. Приходите всей семьёй.",
              category: "афиша",
            }),
            modelItem("cinema", {
              headline: "Премьера в кинозале",
              lead: "5 и 6 декабря в кинозале ГДК идут сеансы.",
              category: "афиша",
            }),
            modelItem("banny", {
              headline: "В Банном лесу зажгли ёлку",
              lead: "В первый день зимы в Банном лесу зажгли ёлку и показали спектакль.",
              category: "news",
            }),
          ],
          clusters: [],
        });
      },
    }),
  );
  assert.equal(calls, 3);
  const saved = results.read(NOW);
  assert.equal(saved.items.disco?.guardVersion, GUARD_VERSION);
  assert.equal(saved.items.cinema?.category, null);
  assert.equal(saved.items.banny?.category, "news");
  assert.match(saved.items.disco?.lead ?? "", /Ленина/);

  const pages = pagesWithLlm(digest([disco, cinema, forest]), saved, NOW);
  const byId = new Map(pages.news.map((row) => [row.id, row]));
  assert.match(byId.get("disco")?.lead ?? "", /им\. В\. И\. Ленина/);
  assert.equal(byId.get("disco")?.section, "afisha");
  assert.equal(byId.get("cinema")?.section, "news");
  assert.equal(byId.get("cinema")?.lead, "5 и 6 декабря в кинозале ГДК идут сеансы.");
  assert.equal(byId.get("banny")?.section, "news");

  calls = 0;
  const again = await runLlmCycle(
    deps({
      digest: digest([disco, cinema, forest]),
      results,
      fetchImpl: async () => {
        calls += 1;
        throw new Error("must not call");
      },
    }),
  );
  assert.equal(calls, 0);
  assert.equal(again.skipped, "idle");
});

test("discard skips the rewrite and keep publishes after two calls", async () => {
  const junk = item({
    id: "junk",
    at: "2026-12-07T09:00:00.000Z",
    text: "Подписывайтесь на канал и покупайте курс.",
  });
  const kept = item({
    id: "kept",
    at: "2026-12-07T08:00:00.000Z",
    text: "Во дворе на Чкалова починили фонарь у арки.",
  });
  const steps: string[] = [];
  const results = createMemoryResults();
  const report = await runLlmCycle({
    ...deps({
      digest: digest([junk, kept]),
      results,
      fetchImpl: async () => chat({ items: [], clusters: [] }),
    }),
    fetchImpl: async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "")) as { messages: { content: string }[] };
        const payload = JSON.parse(body.messages[1]?.content ?? "{}") as { step?: string; id?: string; items?: { id: string }[] };
        if (payload.step === "triage") {
          steps.push(`triage:${payload.id}`);
          if (payload.id === "junk") return chat({ decision: "discard", section: "news", reason: "spam" });
          return chat({ decision: "keep", section: "news", reason: null });
        }
        steps.push(`write:${payload.items?.[0]?.id}`);
        return chat({
          items: [modelItem(payload.items?.[0]?.id ?? "kept", { headline: "Фонарь у арки снова горит", body: "Во дворе на улице Чкалова после ремонта снова горит фонарь у арки." })],
          clusters: [],
        });
      },
  });
  assert.deepEqual(steps, ["triage:junk", "triage:kept", "write:kept"]);
  assert.equal(report.requestsUsedToday, 3);
  assert.equal(results.read(NOW).items.junk?.verdict, "hide");
  assert.equal(results.read(NOW).items.junk?.triage, "discard");
  assert.equal(results.read(NOW).items.kept?.body?.includes("горит"), true);
});

test("a kept post waits for the next budget slot before the rewrite", async () => {
  const post = item({
    id: "slot",
    at: "2026-12-07T08:00:00.000Z",
    text: "Во дворе на Чкалова починили фонарь у арки.",
  });
  const results = createMemoryResults();
  const budget = createMemoryBudget({ day: "2026-12-07", used: 49, lastRunAt: null });
  const first = await runLlmCycle(
    deps({
      digest: digest([post]),
      results,
      budget,
      now: NOW,
      fetchImpl: async () => chat({ items: [modelItem("slot")], clusters: [] }),
    }),
  );
  assert.equal(first.requestsUsedToday, 50);
  assert.equal(results.read(NOW).items.slot?.triage, "keep");
  assert.equal(results.read(NOW).items.slot?.body ?? null, null);
  const second = await runLlmCycle(
    deps({
      digest: digest([post]),
      results,
      budget,
      now: AFTER_MIDNIGHT,
      fetchImpl: async () =>
        chat({
          items: [modelItem("slot", { headline: "Фонарь у арки снова горит", body: "Во дворе на улице Чкалова после ремонта снова горит фонарь у арки." })],
          clusters: [],
        }),
    }),
  );
  assert.equal(second.requestsUsedToday, 1);
  assert.equal(results.read(AFTER_MIDNIGHT).items.slot?.headline, "Фонарь у арки снова горит");
});

test("a full rewrite is stored and a new number in the body is dropped", async () => {
  const text = "Во дворе на Чкалова починили фонарь у арки. Жители просили об этом всю осень.";
  const post = item({
    id: "lamp",
    at: "2026-12-07T08:00:00.000Z",
    text,
    title: "Сырой фонарь",
    lead: "Сырой лид",
  });
  const results = createMemoryResults();
  await runLlmCycle(
    deps({
      digest: digest([post]),
      results,
      fetchImpl: async () =>
        chat({
          items: [
            modelItem("lamp", {
              headline: "Фонарь у арки снова горит",
              lead: "Во дворе на Чкалова починили фонарь.",
              body: "Во дворе на улице Чкалова снова работает фонарь у арки. Жители всю осень обращались с этой просьбой.",
            }),
          ],
          clusters: [],
        }),
    }),
  );
  const saved = results.read(NOW);
  assert.match(saved.items.lamp?.body ?? "", /просьбой/);
  assert.equal(saved.items.lamp?.guardVersion, GUARD_VERSION);
  assert.equal(saved.items.lamp?.sourceChars, text.length);
  assert.match(SYSTEM_PROMPT, /полный пересказ/);
  assert.match(SYSTEM_PROMPT, /третье лицо/);
  const poisoned = applyLlmEdits(
    digest([post]),
    {
      items: {
        lamp: stored({
          id: "lamp",
          headline: "Фонарь у арки",
          lead: "Во дворе снова тихо.",
          body: "Фонарь починили за 5000 рублей.",
          sourceChars: text.length,
        }),
      },
      clusters: {},
    },
    NOW,
  );
  assert.equal(poisoned.items[0]?.rewrite ?? null, null);
  assert.equal(poisoned.items[0]?.title, "Сырой фонарь");

  const cut = applyLlmEdits(
    digest([
      item({
        id: "disco",
        at: POSTED,
        text: DISCO,
        title: "Сырой заголовок диско",
        lead: "Сырой лид",
      }),
    ]),
    {
      items: {
        disco: stored({
          id: "disco",
          headline: "Зимнее диско",
          lead: "19 декабря в 17:00 в ДК им. В. И. Ленина пройдёт концерт.",
          body: "19 декабря в 17:00 ДК им. В. И.",
          sourceChars: DISCO.length,
        }),
      },
      clusters: {},
    },
    NOW,
  );
  assert.equal(cut.items[0]?.rewrite ?? null, null);
  assert.equal(cut.items[0]?.title, "Зимнее диско");
});

test("eighty nine items stay inside the daily request budget", () => {
  const at = (index: number) =>
    new Date(Date.parse("2026-12-01T00:00:00.000Z") + index * 60_000).toISOString();
  const pack = (length: number) =>
    Array.from({ length: 89 }, (_, index) =>
      item({
        id: `n${String(index).padStart(2, "0")}`,
        at: at(index),
        text: "а".repeat(length),
        title: "Заметка",
      }),
    );
  assert.equal(requestsForFullCoverage(pack(1400), 8, 12_000, 50), 18);
  const stretched = requestsForFullCoverage(pack(9000), 8, 12_000, 50);
  assert.equal(stretched, 50);
  assert.ok(stretched <= 50);
});

test("a truncated batch is split in half and is not stored as a permanent failure", async () => {
  const posts = ["later", "sooner"].map((id, index) =>
    item({
      id,
      at: new Date(Date.parse("2026-12-07T06:00:00.000Z") + index * 3_600_000).toISOString(),
      text: "Во дворе на Чкалова починили фонарь у арки.",
    }),
  );
  const seen: string[][] = [];
  const results = createMemoryResults();
  const report = await runLlmCycle(
    deps({
      digest: digest(posts),
      results,
      config: config({ batchSize: 2 }),
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "")) as { messages: { content: string }[] };
        const payload = JSON.parse(body.messages[1]?.content ?? "{}") as { items: { id: string }[] };
        const ids = payload.items.map((row) => row.id);
        seen.push(ids);
        if (ids.length > 1) {
          return new Response(
            JSON.stringify({
              choices: [{ finish_reason: "length", message: { content: "{" } }],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return chat({
          items: ids.map((id) =>
            modelItem(id, {
              headline: `Заголовок ${id}`,
              body: "Фонарь у арки во дворе на Чкалова снова горит после ремонта.",
            }),
          ),
          clusters: [],
        });
      },
    }),
  );
  assert.equal(seen[0]?.length, 1);
  assert.deepEqual(
    seen.map((ids) => ids.length),
    [1, 1],
  );
  assert.equal(report.sent, 2);
  assert.equal(results.read(NOW).items.later?.fallback, "ok");
  assert.equal(results.read(NOW).items.sooner?.fallback, "ok");
  assert.equal(results.read(NOW).items.later?.attempts, 0);
  assert.equal(JSON.stringify(report).includes("test-key"), false);
});

test("status counts the catalog, retryable failures, and the last error", async () => {
  const fresh = item({
    id: "fresh",
    at: "2026-12-07T10:00:00.000Z",
    text: "Во дворе на Чкалова починили фонарь у арки.",
  });
  const older = item({
    id: "older",
    at: "2026-12-07T08:00:00.000Z",
    text: "Во дворе на Чкалова починили фонарь у арки.",
  });
  const source = digest([fresh], { catalog: [fresh, older] });
  const reason = "finish=length bytes=1200 output cut off";
  const results = createMemoryResults({
    items: {
      older: stored({
        id: "older",
        fallback: "invalid",
        attempts: 1,
        guardVersion: GUARD_VERSION,
        lastError: reason,
      }),
    },
    clusters: {},
    lastError: reason,
  });
  const status = await readStatus(NOW, {
    budget: createMemoryBudget({ day: "2026-12-07", used: 12, lastRunAt: null }),
    results,
    peek: () => source,
  });
  assert.equal(status.pending, 2);
  assert.equal(status.failed, 1);
  assert.equal(status.lastError, reason);
  assert.equal(JSON.stringify(status).includes("test-key"), false);
});

test("closeIds lets a factual headline through and still rejects a copied body", () => {
  const post = item({
    id: "disco",
    at: "2026-12-07T08:00:00.000Z",
    title: "«Зимнее диско» — новогодний концерт в ДК им. В. И. Ленина",
    text: DISCO,
  });
  const headline = "Новогодний концерт Зимнее диско пройдёт в ДК Ленина";
  assert.equal(tooSimilar(DISCO, headline), false);
  const open = closeIds([post], {
    items: [
      {
        id: "disco",
        headline,
        lead: "19 декабря в ДК Ленина пройдёт концерт.",
        body: "19 декабря в 17:00 в ДК им. В. И. Ленина пройдёт новогодний отчётный концерт «Зимнее диско». На сцене выступят юные артисты и взрослые коллективы, зрителей поздравят Дед Мороз и Снегурочка.",
        category: "афиша",
        verdict: "publish",
        reason: null,
      },
    ],
    clusters: [],
    rejectedIds: [],
  });
  assert.equal(open.size, 0);
  const copied = closeIds([post], {
    items: [
      {
        id: "disco",
        headline: "Редакция коротко о вечере в доме культуры",
        lead: "Лид редакции.",
        body: DISCO,
        category: "афиша",
        verdict: "publish",
        reason: null,
      },
    ],
    clusters: [],
    rejectedIds: [],
  });
  assert.equal(copied.has("disco"), true);
});
