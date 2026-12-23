import assert from "node:assert/strict";
import test from "node:test";
import { afishaStillOn } from "../afisha-window.ts";
import { collapseAfisha } from "../archive/feed.ts";
import type { ArchiveCard } from "../archive/map.ts";
import { runLlmCycle } from "../llm/run.ts";
import { createMemoryBudget } from "../llm/budget.ts";
import { createMemoryLock } from "../llm/lock.ts";
import { createMemoryResults } from "../llm/results.ts";
import type { CityDigest, CityItem } from "../city-feed.ts";
import { parsePosterEvents, posterVisionEligible, splitPosterEvents } from "./vision.ts";

const POSTED = "2026-12-20T10:00:00Z";

test("vision runs only for a dateless poster with afisha signals", () => {
  const base = { image: "https://cdn.example/poster.jpg", source: "kraftyou", sourceTitle: "Крафт", at: POSTED };
  assert.equal(
    posterVisionEligible({ ...base, text: "Приглашаем в Банный лес", title: "Афиша" }),
    true,
  );
  assert.equal(posterVisionEligible({ ...base, source: "krasnogdk", text: "Смотрите фото", title: "ГДК" }), true);
  assert.equal(
    posterVisionEligible({ ...base, text: "Концерт 27 декабря", title: "Афиша" }),
    false,
  );
  assert.equal(posterVisionEligible({ ...base, text: "Во дворе починили фонарь", title: "Двор" }), false);
  assert.equal(posterVisionEligible({ ...base, image: null, text: "Приглашаем", title: "Афиша" }), false);
});

test("a poster with two dates becomes two stable cards and dedup keeps one slot", () => {
  const events = parsePosterEvents(
    {
      events: [
        { title: "Ёлка", date: "26 декабря", time: "12:00", venue: "Банный лес", price: null, details: null },
        { title: "Ёлка", date: "27 декабря", time: "12:00", venue: "Банный лес", price: "вход свободный", details: null },
      ],
    },
    POSTED,
  );
  assert.equal(events[0]?.date, "2026-12-26");
  assert.equal(events[1]?.price, "вход свободный");
  const split = splitPosterEvents("park/1", events);
  assert.deepEqual(
    split.map((row) => row.id),
    ["park/1#2026-12-26#0", "park/1#2026-12-27#1"],
  );
  const card = (id: string, date: string): ArchiveCard =>
    ({
      id,
      title: "Ёлка",
      lead: "",
      eventDate: date,
      eventTime: "12:00",
      venue: "Банный лес",
      price: null,
      section: "afisha",
    }) as ArchiveCard;
  const kept = collapseAfisha([card("park/1#2026-12-26#0", "2026-12-26"), card("kraftyou/9", "2026-12-26")]);
  assert.equal(kept.length, 1);
});

test("the earlier poster date expires at midnight while the later card stays", () => {
  const afterFirst = Date.parse("2026-12-26T21:00:00Z");
  assert.equal(afishaStillOn("2026-12-26", POSTED, afterFirst), false);
  assert.equal(afishaStillOn("2026-12-27", POSTED, afterFirst), true);
});

test("poster text reaches triage and the rewrite", async () => {
  const item: CityItem = {
    id: "park/2",
    at: POSTED,
    text: "Приглашаем в Банный лес",
    url: "https://t.me/park/2",
    source: "park",
    sourceTitle: "Парк",
    image: "https://cdn.example/poster.jpg",
    forwardedFrom: null,
    kind: "news",
    title: "Афиша",
    lead: "Приглашаем",
    fingerprint: "park/2",
    alsoReported: [],
    dedup: { clusterId: "park/2", stage: "none", score: 1, borderline: false },
  };
  const digest = {
    updatedAt: POSTED,
    dropped: 0,
    sources: [],
    items: [item],
    catalog: [item],
    slots: {
      water: { state: "no", line: "" },
      power: { state: "no", line: "" },
      road: { state: "no", line: "" },
    },
    events: [],
    outages: [],
    afisha: [],
    dedupStats: {
      before: 1,
      after: 1,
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
  } as CityDigest;
  const seen: string[] = [];
  const results = createMemoryResults();
  await runLlmCycle({
    now: Date.parse(POSTED),
    config: {
      enabled: true,
      apiKey: "k",
      baseUrl: "https://api.deepseek.com",
      model: "m",
      cronToken: null,
      intervalMs: 60_000,
      dailyBudget: 50,
      batchSize: 1,
      maxInputChars: 12_000,
      resultTtlMs: 86_400_000,
    },
    fetchImpl: async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "")) as { messages: { content: string }[] };
      seen.push(body.messages[1]?.content ?? "");
      const payload = JSON.parse(body.messages[1]?.content ?? "{}") as { step?: string };
      const content =
        payload.step === "triage"
          ? { decision: "keep", section: "афиша", reason: null }
          : {
              items: [
                {
                  id: "park/2",
                  headline: "Ёлка в Банном лесу",
                  lead: "26 декабря в Банном лесу пройдёт ёлка.",
                  body: "26 декабря в Банном лесу пройдёт ёлка для детей.",
                  category: "афиша",
                  verdict: "publish",
                  reason: null,
                },
              ],
              clusters: [],
            };
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }] }), {
        status: 200,
      });
    },
    budget: createMemoryBudget({ day: "2026-12-20", used: 0, lastRunAt: null }),
    results,
    lock: createMemoryLock(),
    digest,
    usePeek: false,
    peek: () => null,
    load: async () => null,
    log: () => {},
    readPoster: async () => "Ёлка, 26 декабря, 12:00, Банный лес",
  });
  assert.match(seen[0] ?? "", /26 декабря/);
  assert.match(seen[1] ?? "", /26 декабря/);
  assert.equal(results.read(Date.parse(POSTED)).items["park/2"]?.category, "афиша");
});
