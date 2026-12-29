import assert from "node:assert/strict";
import test from "node:test";
import { dedupeStoredRows } from "./feed.ts";
import type { StoredArchiveRow } from "./map.ts";

function makeRow(partial: Partial<StoredArchiveRow> & { id: string; url: string }): StoredArchiveRow {
  return {
    id: partial.id,
    source: partial.source ?? "Push_kaa",
    source_title: partial.source_title ?? "Администрация округа",
    url: partial.url,
    title: partial.title ?? "Заголовок",
    lead: partial.lead ?? "",
    body: partial.body ?? "Текст",
    rewritten_title: partial.rewritten_title ?? "Переписанный заголовок",
    rewritten_lead: partial.rewritten_lead ?? "Лид",
    rewritten_body: partial.rewritten_body ?? "Переписанный текст",
    rubric: partial.rubric ?? "afisha",
    published_at: partial.published_at ?? "2026-12-28T15:45:38.000Z",
    event_date: null,
    event_time: null,
    venue: null,
    price: null,
    address: null,
    image_url: null,
    cluster_id: partial.cluster_id ?? partial.id,
    dedup_stage: partial.dedup_stage ?? "none",
    dedup_score: partial.dedup_score ?? 1,
    dedup_borderline: false,
    also_reported: partial.also_reported ?? [],
    outages: [],
    afisha: [],
    members: [],
    fingerprint: partial.id,
    first_seen: "2026-12-28T15:45:38.000Z",
    last_seen: "2026-12-28T15:45:38.000Z",
  };
}

test("dedupeStoredRows hides a row whose URL is already absorbed in also_reported", () => {
  const push = makeRow({
    id: "Push_kaa/43115",
    url: "https://t.me/Push_kaa/43115",
    published_at: "2026-12-28T15:45:38.000Z",
    dedup_stage: "fuzzy",
    cluster_id: "cluster-pushkin",
    also_reported: [
      {
        source: "Красноармейск.ру (ВК)",
        url: "https://vk.ru/wall-123_35551",
        title: "Афиша по Пушкинской карте",
        publishedAt: "2026-12-28T13:20:54.000Z",
      },
    ],
  });
  const vk = makeRow({
    id: "vk:krasnoarmru/35551",
    source: "krasnoarmru",
    source_title: "Красноармейск.ру (ВК)",
    url: "https://vk.ru/wall-123_35551",
    published_at: "2026-12-28T13:20:54.000Z",
    dedup_stage: "none",
    cluster_id: "vk:krasnoarmru/35551",
  });
  const other = makeRow({
    id: "krasno_online/9300",
    url: "https://t.me/krasno_online/9300",
    published_at: "2026-12-28T14:00:00.000Z",
  });

  const result = dedupeStoredRows([push, other, vk]);
  assert.deepEqual(
    result.map((r) => r.id),
    ["Push_kaa/43115", "krasno_online/9300"],
  );
});

test("dedupeStoredRows never drops both rows on mutual also_reported", () => {
  const a = makeRow({
    id: "a/1",
    url: "https://example.com/a",
    published_at: "2026-12-28T12:00:00.000Z",
    also_reported: [{ source: "B", url: "https://example.com/b", title: "B", publishedAt: "2026-12-28T13:00:00.000Z" }],
  });
  const b = makeRow({
    id: "b/2",
    url: "https://example.com/b",
    published_at: "2026-12-28T13:00:00.000Z",
    also_reported: [{ source: "A", url: "https://example.com/a", title: "A", publishedAt: "2026-12-28T12:00:00.000Z" }],
  });

  const result = dedupeStoredRows([b, a]);
  assert.deepEqual(
    result.map((r) => r.id),
    ["a/1"],
  );
});

test("dedupeStoredRows collapses rows sharing the same non-none cluster_id", () => {
  const a = makeRow({
    id: "a/1",
    url: "https://example.com/a",
    published_at: "2026-12-28T12:00:00.000Z",
    cluster_id: "c-42",
    dedup_stage: "fact",
  });
  const b = makeRow({
    id: "b/2",
    url: "https://example.com/b",
    published_at: "2026-12-28T13:00:00.000Z",
    cluster_id: "c-42",
    dedup_stage: "fact",
  });

  const result = dedupeStoredRows([b, a]);
  assert.deepEqual(
    result.map((r) => r.id),
    ["a/1"],
  );
});
