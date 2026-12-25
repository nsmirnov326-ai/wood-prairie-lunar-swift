import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { ARCHIVE_MIGRATIONS } from "../archive/migrations.ts";
import {
  REWRITE_QUEUE_BASE,
  REWRITE_QUEUE_FRESH,
  REWRITE_QUEUE_SELECT,
} from "../archive/store.ts";
import type { CityDigest, CityItem } from "../city-feed.ts";
import { createMemoryBudget } from "./budget.ts";
import type { FetchLike } from "./client.ts";
import type { LlmConfig } from "./config.ts";
import {
  digestItemIsFresh,
  isFreshForAutomaticRewrite,
  mergeArchiveRewriteState,
  rewriteCutoffIso,
} from "./freshness.ts";
import { createMemoryLock } from "./lock.ts";
import { createMemoryResults, emptySnapshot } from "./results.ts";
import { needsRewrite, runLlmCycle, runLlmForPost } from "./run.ts";

const NOW = Date.parse("2026-12-25T12:00:00.000Z");
const FRESH_AT = "2026-12-25T11:40:00.000Z";
const OLD_AT = "2026-12-23T12:00:00.000Z";

function config(): LlmConfig {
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
  };
}

function item(id: string, at: string): CityItem {
  const text = "Во дворе на Чкалова починили фонарь у арки дома.";
  return {
    id,
    at,
    text,
    url: `https://t.me/kraftyou/${id}`,
    source: "kraftyou",
    sourceTitle: "Крафт",
    image: null,
    forwardedFrom: null,
    kind: "news",
    title: text.slice(0, 80),
    lead: text,
    fingerprint: id,
    alsoReported: [],
    dedup: { clusterId: id, stage: "none", score: 1, borderline: false },
  };
}

function digest(items: CityItem[]): CityDigest {
  return {
    updatedAt: new Date(NOW).toISOString(),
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
  };
}

function chat(content: unknown): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }] }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function rewriteFetch(seen: string[]): FetchLike {
  return async (_url, init) => {
    const body = JSON.parse(String(init?.body ?? "")) as { messages?: { content?: string }[] };
    const payload = JSON.parse(body.messages?.[1]?.content ?? "{}") as {
      step?: string;
      items?: { id: string }[];
      id?: string;
    };
    if (payload.step === "triage") {
      if (payload.id) seen.push(`triage:${payload.id}`);
      return chat({ decision: "keep", section: "news", reason: null });
    }
    const ids = (payload.items ?? []).map((entry) => entry.id);
    seen.push(...ids);
    return chat({
      items: ids.map((id) => ({
        id,
        headline: "Фонарь у арки снова горит",
        lead: "Во дворе на Чкалова починили фонарь.",
        body: "Во дворе на улице Чкалова снова работает фонарь у арки. Жители давно ждали этой починки.",
        category: "news",
        verdict: "publish",
        reason: null,
      })),
      clusters: [],
    });
  };
}

async function archive() {
  const pg = new PGlite();
  for (const file of ARCHIVE_MIGRATIONS) await pg.exec(file.sql);
  return pg;
}

async function insert(
  pg: PGlite,
  row: { id: string; at: string; firstSeen: string; rewritten?: string | null },
) {
  await pg.query(
    `INSERT INTO archive_items (
       id, source, source_title, url, title, lead, body, rubric, published_at,
       fingerprint, first_seen, last_seen, rewritten_body, hidden_reason, rewrite_attempts
     ) VALUES ($1, 'kraftyou', 'Крафт', $2, $3, '', $4, 'news', $5, $1, $6, $6, $7, NULL, 0)`,
    [
      row.id,
      `https://t.me/${row.id}`,
      "Сырой фонарь",
      "Во дворе на Чкалова починили фонарь у арки дома.",
      row.at,
      row.firstSeen,
      row.rewritten ?? null,
    ],
  );
}

test("fresh download stays eligible after a restart with an empty disk", () => {
  assert.equal(isFreshForAutomaticRewrite({ firstSeen: FRESH_AT, publishedAt: OLD_AT }, NOW), true);
  assert.equal(isFreshForAutomaticRewrite({ firstSeen: OLD_AT, publishedAt: OLD_AT }, NOW), false);
  assert.equal(digestItemIsFresh({ at: FRESH_AT }, NOW), true);
  assert.equal(digestItemIsFresh({ at: OLD_AT }, NOW), false);
});

test("postgres queue keeps a fresh post after redeploy and skips archive older than a day", async () => {
  const pg = await archive();
  try {
    await insert(pg, { id: "fresh/1", at: FRESH_AT, firstSeen: FRESH_AT });
    await insert(pg, { id: "caught/1", at: OLD_AT, firstSeen: FRESH_AT });
    await insert(pg, { id: "old/1", at: OLD_AT, firstSeen: OLD_AT });
    const cutoff = rewriteCutoffIso(NOW);
    const queued = await pg.query<{ id: string }>(
      `${REWRITE_QUEUE_SELECT}
       WHERE ${REWRITE_QUEUE_BASE}
         AND ${REWRITE_QUEUE_FRESH}
       ORDER BY id`,
      [cutoff],
    );
    assert.deepEqual(
      queued.rows.map((row) => row.id),
      ["caught/1", "fresh/1"],
    );
    const old = await pg.query<{ id: string }>(
      `${REWRITE_QUEUE_SELECT}
       WHERE id = 'old/1'
         AND ${REWRITE_QUEUE_BASE}
         AND ${REWRITE_QUEUE_FRESH}`,
      [cutoff],
    );
    assert.equal(old.rows.length, 0);
  } finally {
    await pg.close();
  }
});

test("empty llm snapshot after redeploy still treats postgres rewrite as done", () => {
  const merged = mergeArchiveRewriteState(
    emptySnapshot(),
    [
      {
        id: "done/1",
        rewritten_title: "Фонарь горит",
        rewritten_lead: "Двор снова светлый.",
        rewritten_body: "Во дворе снова горит фонарь у арки.",
        hidden_reason: null,
        rewrite_attempts: 0,
      },
      {
        id: "fail/1",
        rewritten_title: null,
        rewritten_lead: null,
        rewritten_body: null,
        hidden_reason: "failed",
        rewrite_attempts: 3,
      },
    ],
    NOW,
  );
  const done = item("done/1", FRESH_AT);
  const failed = item("fail/1", FRESH_AT);
  assert.equal(needsRewrite(done, merged.items["done/1"]), false);
  assert.equal(needsRewrite(failed, merged.items["fail/1"]), false);
  assert.equal(merged.items["done/1"]?.body, "Во дворе снова горит фонарь у арки.");
  assert.equal(merged.items["fail/1"]?.attempts, 3);
});

test("automatic cycle rewrites a fresh post and leaves a day-old archive item", async () => {
  const seen: string[] = [];
  const results = createMemoryResults();
  const report = await runLlmCycle({
    now: NOW,
    config: config(),
    fetchImpl: rewriteFetch(seen),
    budget: createMemoryBudget({ day: "2026-12-25", used: 0, lastRunAt: null }),
    results,
    lock: createMemoryLock(),
    digest: digest([item("fresh/cycle", FRESH_AT), item("old/cycle", OLD_AT)]),
    usePeek: false,
    peek: () => null,
    load: async () => null,
    log: () => {},
    applyFreshness: true,
  });
  assert.equal(report.sent, 1);
  assert.deepEqual(
    seen.filter((id) => !id.startsWith("triage:")),
    ["fresh/cycle"],
  );
  assert.equal(results.read(NOW).items["fresh/cycle"]?.fallback, "ok");
  assert.equal(results.read(NOW).items["old/cycle"], undefined);
});

test("manual run rewrites a queued post older than a day", async () => {
  const seen: string[] = [];
  const results = createMemoryResults();
  const report = await runLlmForPost("old/manual", {
    now: NOW,
    config: config(),
    fetchImpl: rewriteFetch(seen),
    budget: createMemoryBudget({ day: "2026-12-25", used: 0, lastRunAt: null }),
    results,
    lock: createMemoryLock(),
    digest: digest([item("old/manual", OLD_AT), item("other/manual", FRESH_AT)]),
    usePeek: false,
    peek: () => null,
    load: async () => null,
    log: () => {},
  });
  assert.equal(report.sent, 1);
  assert.deepEqual(
    seen.filter((id) => !id.startsWith("triage:")),
    ["old/manual"],
  );
  assert.equal(results.read(NOW).items["old/manual"]?.fallback, "ok");
  assert.equal(results.read(NOW).items["other/manual"], undefined);
});
