import assert from "node:assert/strict";
import test from "node:test";
import { eventOf } from "./archive/feed.ts";
import { latestAfishaDate } from "./archive/map.ts";
import { afishaStillOn } from "./afisha-window.ts";
import type { ArchiveCard } from "./archive/map.ts";

test("afisha stays through the Moscow end of its last date and does not expire without one", () => {
  const during = Date.parse("2026-12-20T20:30:00Z");
  const after = Date.parse("2026-12-20T21:30:00Z");
  assert.equal(afishaStillOn("2026-12-20", "2026-12-01T10:00:00Z", during), true);
  assert.equal(afishaStillOn("2026-12-20", "2026-12-01T10:00:00Z", after), false);
  const posted = "2026-12-01T10:00:00Z";
  assert.equal(afishaStillOn(null, posted, Date.parse("2026-12-09T21:30:00Z")), true);
  assert.equal(afishaStillOn(null, posted, Date.parse("2027-03-01T00:00:00Z")), true);
  assert.equal(afishaStillOn("", posted, Date.parse("2027-03-01T00:00:00Z")), true);
});

test("a missing extractor date takes the latest date written in the post", () => {
  const text = "Ёлка для детей 20 декабря и повтор 27 декабря в доме культуры.";
  assert.equal(latestAfishaDate(text, "2026-12-10T10:00:00Z"), "2026-12-27");
  assert.equal(latestAfishaDate("Приходите на ёлку", "2026-12-10T10:00:00Z"), null);
});

test("relative phrases follow the Moscow publication day and lose to a written date", () => {
  const wednesday = "2026-12-09T10:00:00Z";
  assert.equal(latestAfishaDate("В кинозале ГДК на этой неделе три премьеры", wednesday), "2026-12-13");
  assert.equal(latestAfishaDate("Концерт завтра", wednesday), "2026-12-10");
  assert.equal(latestAfishaDate("Ярмарка в выходные", wednesday), "2026-12-13");
  assert.equal(latestAfishaDate("Ёлка 27 декабря, приходите завтра", wednesday), "2026-12-27");
});

test("a 24 December event stays through Moscow midnight and is gone at 00:00 on the 25th", () => {
  assert.equal(afishaStillOn("2026-12-24", null, Date.parse("2026-12-24T20:59:59Z")), true);
  assert.equal(afishaStillOn("2026-12-24", null, Date.parse("2026-12-24T21:00:00Z")), false);
});

test("an undated afisha card says the date is being checked", () => {
  const card = {
    id: "krasnogdk/1",
    title: "Премьера",
    lead: "",
    eventDate: null,
    eventTime: null,
    venue: null,
    price: null,
    href: "/archive/1",
    sourceTitle: "ГДК",
    also: "",
    image: null,
    at: "2026-12-09T10:00:00Z",
  } as ArchiveCard;
  const view = eventOf(card);
  assert.equal(view.day, "Дата уточняется");
  assert.equal(view.month, "");
  assert.equal(view.sort, "9999-99-99");
});
