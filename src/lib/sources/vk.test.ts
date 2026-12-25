import assert from "node:assert/strict";
import test from "node:test";
import { digestItemIsFresh, isFreshForAutomaticRewrite } from "../llm/freshness.ts";
import { photoCleanEligible } from "../photos/run.ts";
import { loadSources } from "./load.server.ts";
import {
  loadVkWall,
  parseVkWall,
  vkApiErrorMessage,
  vkPostId,
  vkPostUrl,
  vkWallRequestUrl,
} from "./vk.ts";

const DOMAIN = "library_krasno";
const SOURCE = { source: DOMAIN, title: "Библиотеки Красноармейска (ВК)", domain: DOMAIN };
const NOW = Date.parse("2026-12-25T12:00:00.000Z");
const FRESH_UNIX = Math.floor(Date.parse("2026-12-25T10:00:00.000Z") / 1000);
const OLD_UNIX = Math.floor(Date.parse("2026-12-20T10:00:00.000Z") / 1000);

function wall(items: unknown[]) {
  return { response: { count: items.length, items } };
}

function post(overrides: Record<string, unknown> = {}) {
  return {
    id: 42,
    owner_id: -123456,
    from_id: -123456,
    date: FRESH_UNIX,
    text: "В библиотеке на площади сегодня открыли выставку детских рисунков.",
    marked_as_ads: 0,
    attachments: [
      {
        type: "photo",
        photo: {
          sizes: [
            { type: "m", url: "https://cdn.example/small.jpg", width: 130, height: 87 },
            { type: "x", url: "https://cdn.example/mid.jpg", width: 604, height: 403 },
            { type: "w", url: "https://cdn.example/best.jpg", width: 1280, height: 854 },
          ],
        },
      },
    ],
    ...overrides,
  };
}

test("wall.get parser keeps text, date, canonical url and the largest photo", () => {
  const posts = parseVkWall(wall([post()]), SOURCE);
  assert.equal(posts.length, 1);
  assert.equal(posts[0]?.id, vkPostId(DOMAIN, 42));
  assert.equal(posts[0]?.id, "vk:library_krasno/42");
  assert.equal(posts[0]?.at, "2026-12-25T10:00:00.000Z");
  assert.equal(posts[0]?.url, vkPostUrl(-123456, 42));
  assert.equal(posts[0]?.url, "https://vk.com/wall-123456_42");
  assert.equal(posts[0]?.text, "В библиотеке на площади сегодня открыли выставку детских рисунков.");
  assert.equal(posts[0]?.image, "https://cdn.example/best.jpg");
  assert.equal(posts[0]?.source, DOMAIN);
  assert.equal(posts[0]?.sourceTitle, "Библиотеки Красноармейска (ВК)");
});

test("wall.get parser skips ads, empty text and bare reposts", () => {
  const posts = parseVkWall(
    wall([
      post({ id: 1, marked_as_ads: 1, text: "Купите курс английского со скидкой сегодня вечером." }),
      post({ id: 2, text: "   \n\t  " }),
      post({ id: 3, text: "", copy_history: [{ id: 9, text: "Чужой репост без своей подписи про другой город." }] }),
      post({
        id: 4,
        text: "Своя подпись к записи библиотеки: сегодня читаем сказки вслух в детском зале.",
        copy_history: [{ id: 10, text: "Исходная запись." }],
      }),
    ]),
    SOURCE,
  );
  assert.deepEqual(
    posts.map((entry) => entry.id),
    ["vk:library_krasno/4"],
  );
});

test("missing VK_SERVICE_TOKEN skips the community and does not call the API", async () => {
  let calls = 0;
  const batch = await loadVkWall(
    { source: DOMAIN, title: SOURCE.title, scope: "city", domain: DOMAIN },
    async () => {
      calls += 1;
      throw new Error("vk should stay quiet");
    },
    { token: "", now: NOW },
  );
  assert.equal(calls, 0);
  assert.equal(batch.error, "Ключ VK не задан");
  assert.equal(batch.posts, undefined);
});

test("VK API error payload stays on that community", async () => {
  const batch = await loadVkWall(
    { source: DOMAIN, title: SOURCE.title, scope: "city", domain: DOMAIN },
    async (input, init) => {
      const url = String(input);
      assert.equal(url, vkWallRequestUrl(DOMAIN));
      assert.match(url, /domain=library_krasno/);
      assert.match(url, /count=20/);
      assert.match(url, /filter=owner/);
      assert.match(url, /v=5\.199/);
      assert.equal(url.includes("access_token"), false);
      const headers = new Headers(init?.headers);
      assert.equal(headers.get("authorization"), "Bearer test-vk-token");
      return new Response(JSON.stringify({ error: { error_code: 15, error_msg: "Access denied" } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
    { token: "test-vk-token", now: NOW },
  );
  assert.equal(batch.error, "Сообщество VK закрыто или недоступно");
  assert.equal(vkApiErrorMessage({ error: { error_code: 5, error_msg: "User authorization failed" } }), "VK отклонил ключ доступа");
});

test("one broken VK wall does not stop the next community or Telegram", async () => {
  const previous = process.env.VK_SERVICE_TOKEN;
  process.env.VK_SERVICE_TOKEN = "test-vk-token";
  const html =
    '<div class="tgme_widget_message_wrap"><div data-post="kraftyou/10"><time datetime="2026-12-25T10:00:00Z"></time><div class="tgme_widget_message_text">Во дворе на Чкалова снова горит фонарь у арки дома, жители уже написали в чат.</div></div></div>';
  try {
    const batches = await loadSources(
      [
        {
          source: "library_krasno",
          title: SOURCE.title,
          scope: "city",
          pages: 1,
          type: "vk",
          adapter: "vk",
          domain: "library_krasno",
        },
        {
          source: "kraftyou",
          title: "Красноармейский Крафт",
          scope: "city",
          pages: 1,
          type: "telegram",
          adapter: "telegram",
        },
      ],
      async (input) => {
        const url = String(input);
        if (url.includes("api.vk.com")) {
          return new Response(JSON.stringify({ error: { error_code: 6, error_msg: "Too many requests" } }), {
            status: 200,
          });
        }
        return new Response(html, { status: 200 });
      },
    );
    assert.equal(batches[0]?.error, "VK временно ограничил частоту запросов");
    assert.equal(batches[1]?.error, undefined);
    assert.equal(batches[1]?.posts?.[0]?.source, "kraftyou");
  } finally {
    if (previous === undefined) delete process.env.VK_SERVICE_TOKEN;
    else process.env.VK_SERVICE_TOKEN = previous;
  }
});

test("fresh VK posts stay inside the 24h rewrite window and photos wait for DeepSeek", async () => {
  const previous = process.env.VK_SERVICE_TOKEN;
  process.env.VK_SERVICE_TOKEN = "test-vk-token";
  try {
    const batch = await loadVkWall(
      { source: DOMAIN, title: SOURCE.title, scope: "city", domain: DOMAIN },
      async () =>
        new Response(
          JSON.stringify(
            wall([
              post({ id: 7, date: FRESH_UNIX }),
              post({
                id: 8,
                date: OLD_UNIX,
                text: "Старая запись стены библиотеки про прошлогодний праздник во дворе.",
              }),
            ]),
          ),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      { token: "test-vk-token", now: NOW },
    );
    assert.equal(batch.error, undefined);
    assert.deepEqual(
      batch.posts?.map((entry) => entry.id),
      ["vk:library_krasno/7"],
    );
    const freshAt = batch.posts?.[0]?.at ?? "";
    assert.equal(digestItemIsFresh({ at: freshAt }, NOW), true);
    assert.equal(isFreshForAutomaticRewrite({ publishedAt: freshAt, at: freshAt }, NOW), true);
    assert.equal(
      isFreshForAutomaticRewrite({ publishedAt: new Date(OLD_UNIX * 1000).toISOString(), firstSeen: new Date(OLD_UNIX * 1000).toISOString() }, NOW),
      false,
    );
    assert.equal(photoCleanEligible({ rewrittenBody: "", hiddenReason: null }), false);
    assert.equal(photoCleanEligible({ rewrittenBody: "Библиотека открыла выставку.", hiddenReason: null }), true);
  } finally {
    if (previous === undefined) delete process.env.VK_SERVICE_TOKEN;
    else process.env.VK_SERVICE_TOKEN = previous;
  }
});
