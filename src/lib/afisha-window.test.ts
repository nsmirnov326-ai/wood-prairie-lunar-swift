import assert from "node:assert/strict";
import test from "node:test";
import { afishaStillOn } from "./afisha-window.ts";

test("afisha stays through the end date and seven days without one", () => {
  const during = Date.parse("2026-12-20T20:30:00Z");
  const after = Date.parse("2026-12-20T21:30:00Z");
  assert.equal(afishaStillOn("2026-12-20", "2026-12-01T10:00:00Z", during), true);
  assert.equal(afishaStillOn("2026-12-20", "2026-12-01T10:00:00Z", after), false);
  const posted = "2026-12-01T10:00:00Z";
  assert.equal(afishaStillOn(null, posted, Date.parse("2026-12-08T20:00:00Z")), true);
  assert.equal(afishaStillOn(null, posted, Date.parse("2026-12-09T21:30:00Z")), false);
});
