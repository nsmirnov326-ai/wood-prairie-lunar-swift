import assert from "node:assert/strict";
import test from "node:test";
import { cleanConfigFrom, parseModelImage } from "./clean.ts";
import { photoCleanEligible } from "./run.ts";

test("cleaning stays off without a token and the daily cap defaults to 30", () => {
  const off = cleanConfigFrom({ env: {} });
  assert.equal(off.enabled, false);
  assert.equal(off.accountId, "ae30efe1cbde5fa4009b0c602e0c14e9");
  assert.equal(off.cap, 30);
  const on = cleanConfigFrom({ token: "secret-token", enabled: "1", cap: "10", env: {} });
  assert.equal(on.enabled, true);
  assert.equal(on.cap, 10);
  const image = Buffer.from("abc");
  assert.equal(parseModelImage({ result: { image: image.toString("base64") } }, "application/json")?.toString(), "abc");
});

test("photo cleaning waits until the rewrite is published", () => {
  assert.equal(photoCleanEligible({ rewrittenBody: "Готовый текст", hiddenReason: null }), true);
  assert.equal(photoCleanEligible({ rewrittenBody: "", hiddenReason: null }), false);
  assert.equal(photoCleanEligible({ rewrittenBody: "Готовый текст", hiddenReason: "spam" }), false);
  assert.equal(photoCleanEligible({ rewrittenBody: "Готовый текст", hiddenReason: null, deleted: true }), false);
});
