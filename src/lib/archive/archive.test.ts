import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { buildDigest, type CityItem, type PassedPost } from "../city-feed.ts";
import { emptySnapshot } from "../llm/results.ts";
import type { ArchiveHandle } from "./store.ts";
import { createArchiveStore } from "./store.ts";

const URL = process.env.ARCHIVE_TEST_URL || "postgres://krasno@127.0.0.1:5432/krasno";
const shot = emptySnapshot();

let store: ArchiveHandle;

function post(
  id: string,
  text: string,
  extra: Partial<CityItem> = {},
  facts: Pick<PassedPost, "outages" | "afisha"> = { outages: [], afisha: [] },
): PassedPost {
  const item: CityItem = {
    id,
    at: "2026-12-08T09:00:00.000Z",
    text,
    url: `https://t.me/${id}`,
    source: "kraftyou",
    sourceTitle: "Крафт",
    image: null,
    forwardedFrom: null,
    kind: "news",
    title: text.slice(0, 80),
    lead: "",
    fingerprint: id,
    alsoReported: [],
    dedup: { clusterId: id, stage: "none", score: 1, borderline: false },
    ...extra,
  };
  return { item, outages: facts.outages, afisha: facts.afisha };
}

before(async () => {
  store = createArchiveStore(URL);
  const version = await store.version();
  assert.match(version, /PostgreSQL 17/);
});

beforeEach(async () => {
  await store.dropSchema();
  await store.migrate();
});

after(async () => {
  await store.close();
});

test("migrations apply once and a second copy waits instead of double-applying", async () => {
  await store.dropSchema();
  const other = createArchiveStore(URL);
  try {
    const [first, second] = await Promise.all([store.migrate(), other.migrate()]);
    const names = new Set([...first.applied, ...second.applied]);
    assert.equal(names.size, 1);
    assert.equal([...names][0], "0001_archive.sql");
    assert.equal(first.trgm || second.trgm, true);
    const again = await store.migrate();
    assert.deepEqual(again.applied, []);
  } finally {
    await other.close();
  }
});

test("upsert is idempotent and keeps the first time we saw the post", async () => {
  const firstAt = Date.parse("2026-12-01T10:00:00Z");
  const laterAt = Date.parse("2026-12-03T10:00:00Z");
  const text =
    "Уважаемые жители Красноармейска! Завтра отключения воды на улице Чкалова с 9 до 18.";
  const facts = {
    outages: [
      {
        type: "water" as const,
        dates: ["2026-12-04"],
        timeFrom: "09:00",
        timeTo: "18:00",
        places: ["ул. Чкалова"],
        title: "Вода",
      },
    ],
    afisha: [],
  };
  await store.upsertPosts(
    [post("kraftyou/water", text, { kind: "water", title: "Первый заголовок", lead: "первый" }, facts)],
    firstAt,
    shot,
  );
  await store.upsertPosts(
    [
      post(
        "kraftyou/water",
        text,
        { kind: "water", title: "Второй заголовок", lead: "второй лид" },
        facts,
      ),
    ],
    laterAt,
    shot,
  );
  assert.equal(await store.count(), 1);
  const saved = await store.get("kraftyou/water", laterAt, shot);
  assert.ok(saved);
  assert.equal(saved.title, "Второй заголовок");
  assert.equal(saved.lead, "второй лид");
  assert.equal(saved.address, "ул. Чкалова");
  assert.equal(saved.eventDate, "2026-12-04");
  assert.equal(saved.eventTime, "09:00–18:00");
  assert.equal(saved.firstSeen, new Date(firstAt).toISOString());
  assert.equal(saved.lastSeen, new Date(laterAt).toISOString());
  assert.equal(saved.image, null);
});

test("the archive keeps posts the live list already dropped and pages them by date", async () => {
  const now = Date.parse("2026-12-08T12:00:00Z");
  const digest = buildDigest(
    [
      {
        source: "kraftyou",
        title: "Красноармейский Крафт",
        cityOnly: false,
        posts: Array.from({ length: 35 }, (_, index) => ({
          id: `kraftyou/${index}`,
          at: new Date(now - index * 3_600_000).toISOString(),
          text: `Уважаемые жители Красноармейска! ${Array.from({ length: 14 }, (_, word) => `заметка${index}поле${word}`).join(" ")} это отдельный сюжет ${index}.`,
          url: `https://t.me/kraftyou/${index}`,
          source: "kraftyou",
          sourceTitle: "Крафт",
        })),
      },
    ],
    now,
  );
  assert.equal(digest.items.length, 30);
  const saved = await store.upsertDigest(digest, now);
  assert.equal(saved, 35);
  assert.equal(await store.count(), 35);
  const page1 = await store.list({ page: 1 }, now, shot);
  const page2 = await store.list({ page: 2 }, now, shot);
  assert.equal(page1.items.length, 20);
  assert.equal(page2.items.length, 15);
  assert.equal(page1.pages, 2);
  assert.equal(page1.items[0]?.id, "kraftyou/0");
  assert.equal(page2.items[0]?.id, "kraftyou/20");
  assert.equal(page1.items.some((item) => item.id === "kraftyou/34"), false);
  assert.equal(page2.items.some((item) => item.id === "kraftyou/34"), true);

  await store.upsertPosts(
    [
      post(
        "tv/nov",
        "Уважаемые жители Красноармейска! В ноябре на улице Чкалова поменяли светильники у ворот.",
        { at: "2026-11-15T09:00:00Z", kind: "power", title: "Светильники в ноябре" },
      ),
    ],
    now,
    shot,
  );
  const november = await store.list({ month: "2026-11" }, now, shot);
  assert.equal(november.total, 1);
  assert.equal(november.items[0]?.id, "tv/nov");
  const december = await store.list({ month: "2026-12", rubric: "news" }, now, shot);
  assert.equal(december.total, 35);
  const zhkh = await store.list({ rubric: "zhkh" }, now, shot);
  assert.equal(zhkh.total, 1);
  assert.equal(zhkh.items[0]?.kicker, "ЖКХ");

  const again = await store.importIfEmpty(digest, now);
  assert.equal(again, 0);
  assert.equal(await store.count(), 36);
});

test("russian search finds word forms and a partial street falls back to trigrams", async () => {
  const now = Date.parse("2026-12-08T12:00:00Z");
  const text =
    "Уважаемые жители Красноармейска! Завтра отключения воды на улице Чкалова с девяти до восемнадцати, запаситесь заранее.";
  await store.upsertPosts(
    [post("kraftyou/off", text, { kind: "water", title: "Вода на Чкалова", lead: "Запас на вечер" })],
    now,
    shot,
  );
  const found = await store.search({ q: "отключение" }, now, shot);
  assert.equal(found.items.length, 1);
  assert.equal(found.items[0]?.id, "kraftyou/off");
  const marked = [...(found.items[0]?.titleParts ?? []), ...(found.items[0]?.leadParts ?? []), ...(found.items[0]?.snippetParts ?? [])]
    .filter((part) => part.mark)
    .map((part) => part.text)
    .join(" ");
  assert.match(marked.toLowerCase(), /отключен/);

  await store.setTrgm(false);
  const still = await store.search({ q: "отключение" }, now, shot);
  assert.equal(still.items[0]?.id, "kraftyou/off");

  await store.setTrgm(true);
  const street = await store.search({ q: "Чкал" }, now, shot);
  assert.equal(street.items.some((item) => item.id === "kraftyou/off"), true);
});
