import assert from "node:assert/strict";
import test from "node:test";
import { BUILD_STUB } from "../env.server.ts";
import { buildDigest, type CityDigest } from "../city-feed.ts";
import { hasMark, markLoose, parseArchiveQuery, splitMarks } from "./query.ts";
import { archiveConfigured, listArchive, persistCityDigest, searchArchive, sharedStore } from "./store.ts";

test("a build stub is not a database", () => {
  assert.equal(archiveConfigured({ DATABASE_URL: `  ${BUILD_STUB}  ` }), false);
  assert.equal(archiveConfigured({}), false);
  assert.equal(archiveConfigured({ DATABASE_URL: "   " }), false);
  assert.equal(archiveConfigured({ DATABASE_URL: "postgres://localhost/krasno" }), true);
});

test("without a database the archive stays quiet and does not connect", async () => {
  const previous = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    assert.equal(sharedStore(), null);
    assert.equal(await persistCityDigest({} as CityDigest), 0);
    const list = await listArchive({ page: 1 });
    assert.equal(list.enabled, false);
    assert.equal(list.unavailable, false);
    assert.deepEqual(list.items, []);
    const found = await searchArchive({ q: "отключение" });
    assert.equal(found.enabled, false);
    assert.deepEqual(found.items, []);
    const digest = buildDigest([], Date.parse("2026-12-08T12:00:00Z"));
    assert.equal(digest.items.length, 0);
    assert.equal(await persistCityDigest(digest), 0);
  } finally {
    if (previous === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous;
  }
});

test("search marks and archive filters stay strict", () => {
  assert.equal(parseArchiveQuery({ page: "3", rubric: "zhkh", month: "2026-12" }).page, 3);
  assert.equal(parseArchiveQuery({ rubric: "vk", month: "декабря" }).rubric, "");
  assert.equal(parseArchiveQuery({ month: "2026-12" }).month, "2026-12");
  const parts = splitMarks("до \u0001отключения\u0002 воды");
  assert.equal(hasMark(parts), true);
  assert.equal(parts.find((part) => part.mark)?.text, "отключения");
  const loose = markLoose("на улице Чкалова", "Чкалов");
  assert.equal(loose.find((part) => part.mark)?.text, "Чкалов");
});
