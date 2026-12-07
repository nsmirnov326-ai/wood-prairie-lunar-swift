import assert from "node:assert/strict";
import test from "node:test";
import { BUILD_STUB, env, readEnv } from "./env.server.ts";
import { outboundProxyUrl } from "./http-proxy.server.ts";
import { isLongRunningServer, readLlmConfig } from "./llm/config.ts";

test("a build stub is unset and a bracket read keeps a real value", () => {
  const key = "DEEPSEEK_API_KEY";
  const previous = process.env[key];
  try {
    process.env[key] = `  ${BUILD_STUB}  `;
    assert.equal(readEnv(key), undefined);
    assert.equal(env(key), undefined);
    process.env[key] = "  sk-real  ";
    assert.equal(readEnv(key), "sk-real");
    assert.equal(readEnv(key, { [key]: BUILD_STUB }), undefined);
    process.env[key] = "   ";
    assert.equal(readEnv(key), undefined);
  } finally {
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
  }
});

test("numeric LLM settings fall back when the value is a stub or not a number", () => {
  const off = readLlmConfig({
    DEEPSEEK_API_KEY: BUILD_STUB,
    DEEPSEEK_BASE_URL: BUILD_STUB,
    DEEPSEEK_MODEL: BUILD_STUB,
    LLM_CRON_TOKEN: BUILD_STUB,
    LLM_INTERVAL_MS: BUILD_STUB,
    LLM_DAILY_BUDGET: BUILD_STUB,
    LLM_BATCH_SIZE: "nope",
    LLM_MAX_INPUT_CHARS: BUILD_STUB,
  });
  assert.equal(off.enabled, false);
  assert.equal(off.apiKey, null);
  assert.equal(off.cronToken, null);
  assert.equal(off.baseUrl, "https://api.deepseek.com");
  assert.equal(off.model, "deepseek-flash");
  assert.equal(off.intervalMs, 1_800_000);
  assert.equal(off.dailyBudget, 50);
  assert.equal(off.batchSize, 8);
  assert.equal(off.maxInputChars, 12_000);
  assert.equal(Number.isNaN(off.dailyBudget), false);

  const on = readLlmConfig({
    DEEPSEEK_API_KEY: "sk",
    DEEPSEEK_MODEL: "deepseek-v4-pro",
    LLM_DAILY_BUDGET: "12",
    LLM_INTERVAL_MS: "120000",
  });
  assert.equal(on.enabled, true);
  assert.equal(on.model, "deepseek-v4-pro");
  assert.equal(on.dailyBudget, 12);
  assert.equal(on.intervalMs, 120_000);
});

test("a stub VERCEL flag does not turn the in-process timer off", () => {
  assert.equal(isLongRunningServer({ VERCEL: BUILD_STUB }), true);
  assert.equal(isLongRunningServer({ VERCEL: "1" }), false);
  assert.equal(isLongRunningServer({ LLM_SCHEDULER: "off" }), false);
  assert.equal(isLongRunningServer({}), true);
});

test("the outbound proxy ignores a stub and reads the real address", () => {
  assert.equal(
    outboundProxyUrl({ RELAXDEV_PROXY_URL: BUILD_STUB, HTTPS_PROXY: BUILD_STUB }),
    undefined,
  );
  assert.equal(
    outboundProxyUrl({ RELAXDEV_PROXY_URL: "http://10.0.0.1:8888" }),
    "http://10.0.0.1:8888",
  );
  assert.equal(
    outboundProxyUrl({ HTTPS_PROXY: "http://proxy.internal:8080" }),
    "http://proxy.internal:8080",
  );
});
