import assert from "node:assert/strict";
import test from "node:test";
import { balanceSources } from "./source-balance.ts";

test("one source does not take three slots in a row", () => {
  const items = ["a", "b", "c", "d"].map((id, index) => ({
    id,
    at: new Date(Date.parse("2026-12-08T12:00:00Z") - index * 60_000).toISOString(),
    sourceTitle: index === 2 ? "Другой" : "Красноармейский Крафт",
  }));
  const titles = balanceSources(items).map((item) => item.sourceTitle);
  let run = 1;
  for (let i = 1; i < titles.length; i++) {
    run = titles[i] === titles[i - 1] ? run + 1 : 1;
    assert.ok(run <= 2);
  }
  assert.equal(titles.filter((title) => title === "Другой").length, 1);
});
