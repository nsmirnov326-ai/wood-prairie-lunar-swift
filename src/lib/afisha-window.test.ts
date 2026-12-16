import assert from "node:assert/strict";
import test from "node:test";
import { latestAfishaDate } from "./archive/map.ts";
import { afishaStillOn } from "./afisha-window.ts";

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
