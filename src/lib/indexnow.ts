import { SITE_URL } from "./seo.ts";

export const INDEXNOW_KEY = "c4f8a92d7e1b40a68d3c5f9e2b1a7408";
const INDEXNOW_HOST = new URL(SITE_URL).host;
const INDEXNOW_KEY_LOCATION = `${SITE_URL}/${INDEXNOW_KEY}.txt`;
const ENDPOINTS = ["https://yandex.com/indexnow", "https://api.indexnow.org/indexnow"];

/**
 * Уведомляет Яндекс и Bing о новых/обновлённых страницах по протоколу IndexNow.
 * Работает в фоне (fire-and-forget), никогда не блокирует и не роняет пайплайн.
 */
export async function notifyIndexNow(urls: string[]): Promise<void> {
  if (process.env["NODE_TEST_CONTEXT"] || process.env["VITEST"]) return;
  const urlList = Array.from(
    new Set(urls.map((u) => u.trim()).filter((u) => u.startsWith(SITE_URL))),
  ).slice(0, 100);
  if (!urlList.length) return;

  const payload = JSON.stringify({
    host: INDEXNOW_HOST,
    key: INDEXNOW_KEY,
    keyLocation: INDEXNOW_KEY_LOCATION,
    urlList,
  });

  await Promise.allSettled(
    ENDPOINTS.map(async (endpoint) => {
      try {
        await fetch(endpoint, {
          method: "POST",
          headers: { "content-type": "application/json; charset=utf-8" },
          body: payload,
          signal: AbortSignal.timeout(5000),
        });
      } catch {
        // Ошибка внешнего пинга не должна влиять на публикацию.
      }
    }),
  );
}
