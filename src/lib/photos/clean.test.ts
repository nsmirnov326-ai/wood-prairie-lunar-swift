import assert from "node:assert/strict";
import test from "node:test";
import { cleanConfigFrom, parseModelImage, sanitizeCleanError, tokenSource } from "./clean.ts";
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

test("token source and last error stay free of the secret", () => {
  assert.equal(tokenSource(null, {}), "не задан");
  assert.equal(tokenSource(null, { CLOUDFLARE_API_TOKEN: "server-secret-token" }), "переменная сервера (RelaxDev)");
  assert.equal(tokenSource("admin-secret-token", { CLOUDFLARE_API_TOKEN: "server-secret-token" }), "настройки админки");
  const message = sanitizeCleanError(new Error("401 Unauthorized Bearer admin-secret-token"));
  assert.match(message, /401/);
  assert.equal(message.includes("admin-secret-token"), false);
  assert.equal(sanitizeCleanError(new Error("timeout")), "timeout");
});

test("photo cleaning waits until the rewrite is published", () => {
  assert.equal(photoCleanEligible({ rewrittenBody: "Готовый текст", hiddenReason: null }), true);
  assert.equal(photoCleanEligible({ rewrittenBody: "", hiddenReason: null }), false);
  assert.equal(photoCleanEligible({ rewrittenBody: "Готовый текст", hiddenReason: "spam" }), false);
  assert.equal(photoCleanEligible({ rewrittenBody: "Готовый текст", hiddenReason: null, deleted: true }), false);
});
