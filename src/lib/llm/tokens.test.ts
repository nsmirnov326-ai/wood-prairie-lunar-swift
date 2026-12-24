import assert from "node:assert/strict";
import test from "node:test";
import { requestEdit, requestTriage, TRIAGE_MAX_TOKENS, type FetchLike } from "./client.ts";
import type { LlmConfig } from "./config.ts";
import { maxTokensForBatch, REWRITE_MIN_TOKENS } from "./run.ts";
import type { CityItem } from "../city-feed.ts";

const config: LlmConfig = {
  enabled: true,
  apiKey: "test-key",
  baseUrl: "https://api.deepseek.com",
  model: "deepseek-flash",
  cronToken: null,
  intervalMs: 30 * 60 * 1000,
  dailyBudget: 50,
  batchSize: 1,
  maxInputChars: 12_000,
  resultTtlMs: 7 * 24 * 60 * 60 * 1000,
};

function item(): CityItem {
  return {
    id: "kraftyou/1",
    at: "2026-12-24T08:00:00.000Z",
    text: "Во дворе на Чкалова починили фонарь у арки.",
    url: "https://t.me/kraftyou/1",
    source: "kraftyou",
    sourceTitle: "Крафт",
    image: null,
    forwardedFrom: null,
    kind: "news",
    title: "Фонарь",
    lead: "",
    fingerprint: "kraftyou/1",
    alsoReported: [],
    dedup: { clusterId: "kraftyou/1", stage: "none", score: 1, borderline: false },
  };
}

test("triage and rewrite ask DeepSeek for enough output tokens", async () => {
  assert.ok(TRIAGE_MAX_TOKENS >= 1200);
  assert.ok(REWRITE_MIN_TOKENS >= 4096);
  assert.ok(maxTokensForBatch([item()]) >= 4096);

  const bodies: string[] = [];
  const fetchImpl: FetchLike = async (_url, init) => {
    bodies.push(String(init?.body ?? ""));
    return new Response(
      JSON.stringify({
        choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ decision: "keep", section: "news", reason: null }) } }],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
  await requestTriage({
    config,
    payload: { step: "triage", id: "kraftyou/1", text: "текст" },
    fetchImpl,
    systemPrompt: "triage",
  });
  const triage = JSON.parse(bodies[0] ?? "{}") as { max_tokens?: number };
  assert.ok((triage.max_tokens ?? 0) >= 1200);

  const rewriteFetch: FetchLike = async (_url, init) => {
    bodies.push(String(init?.body ?? ""));
    return new Response(
      JSON.stringify({
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: JSON.stringify({
                items: [
                  {
                    id: "kraftyou/1",
                    headline: "Во дворе починили фонарь",
                    lead: "Свет снова горит.",
                    body: "Во дворе на Чкалова починили фонарь.",
                    category: "news",
                    verdict: "publish",
                    reason: null,
                  },
                ],
                clusters: [],
              }),
            },
          },
        ],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
  await requestEdit({
    config,
    payload: { items: [{ id: "kraftyou/1", source: "Крафт", publishedAt: "2026-12-24T08:00:00.000Z", text: "текст" }], borderline: [] },
    fetchImpl: rewriteFetch,
    maxTokens: maxTokensForBatch([item()]),
  });
  const rewrite = JSON.parse(bodies[1] ?? "{}") as { max_tokens?: number };
  assert.ok((rewrite.max_tokens ?? 0) >= 4096);
});
