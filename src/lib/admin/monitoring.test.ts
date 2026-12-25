import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { ARCHIVE_MIGRATIONS } from "../archive/migrations.ts";
import { bindAdminSql, type SqlClient } from "./sql.ts";
import { handleAdminMonitoring } from "./http.ts";
import { signAdminSession } from "./session.ts";
import { listAdminPosts } from "./posts.ts";
import { bindPhotoSql, readPhotoLedger } from "../photos/ledger.ts";
import { readAdminSummary } from "./summary.ts";
import {
  catalogSources,
  humanRewriteError,
  humanSourceError,
  MONITOR_LINKS,
  readAdminMonitoring,
  relativeAgo,
  type MonitorCatalogSource,
  type MonitorDigest,
  type MonitorImages,
  type MonitorLlm,
} from "./monitoring.ts";

const CATALOG: MonitorCatalogSource[] = [
  { id: "kraftyou", title: "Красноармейский Крафт" },
  { id: "krasno_online", title: "Krasno Online" },
  { id: "riamo", title: "РИАМО — тег «Красноармейск»" },
];

const LLM_OK: MonitorLlm = { enabled: true, lastRunAt: "2026-12-25T09:40:00+03:00", lastError: null };
const IMAGES_OK: MonitorImages = {
  cfEnabled: true,
  cfLastError: null,
  cfLastErrorAt: null,
  cfLastOkAt: "2026-12-25T09:35:00+03:00",
};

async function db() {
  const pg = new PGlite();
  for (const file of ARCHIVE_MIGRATIONS) await pg.exec(file.sql);
  const sql: SqlClient = {
    query: async <T extends Record<string, unknown> = Record<string, unknown>>(text: string, params?: unknown[]) => {
      const result = await pg.query(text, params);
      return { rows: result.rows as T[] };
    },
  };
  bindAdminSql(sql);
  bindPhotoSql(sql);
  return { pg, sql };
}

async function insert(
  sql: SqlClient,
  row: {
    id: string;
    source?: string;
    sourceTitle?: string;
    title: string;
    body: string;
    at: string;
    seen?: string;
    rewritten?: string | null;
    hidden?: string | null;
    attempts?: number;
    image?: string | null;
    imageState?: string | null;
    imageError?: string | null;
  },
) {
  const source = row.source ?? "kraftyou";
  await sql.query(
    `INSERT INTO archive_items (
       id, source, source_title, url, title, lead, body, rubric, published_at,
       fingerprint, first_seen, last_seen, rewritten_body, hidden_reason, rewrite_attempts,
       image_url, image_clean_state, image_clean_error
     ) VALUES ($1, $2, $3, $4, $5, '', $6, 'news', $7, $1, $8, $9, $10, $11, $12, $13, $14, $15)`,
    [
      row.id,
      source,
      row.sourceTitle ?? (source === "krasno" ? "Красноармейск Сегодня" : source === "riamo" ? "РИАМО — тег «Красноармейск»" : source === "krasno_online" ? "Krasno Online" : "Красноармейский Крафт"),
      `https://t.me/${row.id}`,
      row.title,
      row.body,
      row.at,
      row.at,
      row.seen ?? row.at,
      row.rewritten ?? null,
      row.hidden ?? null,
      row.attempts ?? 0,
      row.image ?? null,
      row.imageState ?? (row.image ? "ok" : "none"),
      row.imageError ?? null,
    ],
  );
}

function digestOf(nowIso: string, sources: MonitorDigest["sources"]): MonitorDigest {
  return { updatedAt: nowIso, sources };
}

test("human rewrite and source errors stay in plain Russian", () => {
  assert.equal(humanRewriteError("finish=length bytes=1200 output cut off"), "Ответ DeepSeek оборвался на середине");
  assert.equal(humanRewriteError("http 401"), "DeepSeek отклонил ключ доступа");
  assert.equal(humanRewriteError("network"), "Нет связи с DeepSeek");
  assert.equal(humanSourceError("HTTP 503"), "Источник ответил ошибкой");
  assert.equal(humanSourceError("пустой ответ"), "Источник вернул пустую страницу");
  assert.equal(humanSourceError("Ключ VK не задан"), "Ключ VK не задан");
  const now = Date.parse("2026-12-25T10:00:00+03:00");
  assert.equal(relativeAgo(now, now - 12 * 60_000), "12 минут назад");
  assert.equal(relativeAgo(now, now - 2 * 60 * 60_000), "2 часа назад");
});

test("calm monitoring stays quiet when collect, rewrite and photos are healthy", async () => {
  const { pg, sql } = await db();
  try {
    const now = Date.parse("2026-12-25T10:00:00+03:00");
    await insert(sql, {
      id: "live/kraft",
      title: "Утренние новости",
      body: "Во дворе на Чкалова снова горит фонарь у арки.",
      rewritten: "Во дворе снова горит фонарь.",
      at: "2026-12-25T09:40:00+03:00",
      image: "https://cdn.example/news.jpg",
      imageState: "ok",
    });
    await insert(sql, {
      id: "live/online",
      source: "krasno_online",
      title: "Коротко о городе",
      body: "На площади у дома культуры поставили ёлку.",
      rewritten: "На площади поставили ёлку.",
      at: "2026-12-25T09:20:00+03:00",
    });
    await insert(sql, {
      id: "live/riamo",
      source: "riamo",
      title: "Районные новости",
      body: "В Красноармейске открыли каток у городского парка.",
      rewritten: "В городе открыли каток.",
      at: "2026-12-25T08:50:00+03:00",
    });

    const monitoring = await readAdminMonitoring({
      sql,
      now,
      catalog: CATALOG,
      digest: digestOf("2026-12-25T09:50:00+03:00", [
        { id: "kraftyou", title: "Красноармейский Крафт", ok: true },
        { id: "krasno_online", title: "Krasno Online", ok: true },
        { id: "riamo", title: "РИАМО — тег «Красноармейск»", ok: true },
      ]),
      llm: LLM_OK,
      images: IMAGES_OK,
    });

    assert.equal(monitoring.health.length, 3);
    assert.deepEqual(
      monitoring.health.map((card) => card.status),
      ["ok", "ok", "ok"],
    );
    assert.equal(monitoring.attention.length, 0);
    assert.equal(monitoring.failures.length, 0);
    assert.equal(monitoring.calm, true);
    assert.equal(monitoring.calmLine, "Всё работает штатно, вмешательство не требуется");
    assert.match(monitoring.health[0]?.detail ?? "", /минут назад|только что/);
    assert.match(monitoring.health[1]?.detail ?? "", /Сегодня переписано 3/);
    assert.match(monitoring.health[2]?.detail ?? "", /Очищено 1/);
    assert.doesNotMatch(JSON.stringify(monitoring), /pending|401|finish=length|ECONNRESET|prompt|token/i);

    const summary = await readAdminSummary({ sql, now, city: null });
    const posts = await listAdminPosts({ tab: "all" });
    const photos = await readPhotoLedger(sql, { tab: "all" });
    assert.equal(summary.queued.posts, posts.counts.queued);
    assert.equal(summary.queued.photos, photos.counts.pending);
    assert.equal(summary.errors24h.photos, photos.counts.failed);
    assert.equal(posts.counts.queued, 0);
    assert.equal(photos.counts.failed, 0);
  } finally {
    bindAdminSql(null);
    bindPhotoSql(null);
    await pg.close();
  }
});

test("rewrite and photo failures raise attention with matching summary counts", async () => {
  const { pg, sql } = await db();
  try {
    const now = Date.parse("2026-12-25T10:00:00+03:00");
    await insert(sql, {
      id: "live/ok",
      title: "Готовый материал",
      body: "Во дворе на Чкалова снова горит фонарь у арки.",
      rewritten: "Во дворе снова горит фонарь.",
      at: "2026-12-25T09:10:00+03:00",
      image: "https://cdn.example/ok.jpg",
      imageState: "ok",
    });
    await insert(sql, {
      id: "fail/today",
      title: "Сбой редактуры",
      body: "Длинный текст городской новости, который модель не разобрала.",
      hidden: "failed",
      attempts: 3,
      at: "2026-12-25T06:00:00+03:00",
      image: "https://cdn.example/fail.jpg",
      imageState: "failed",
      imageError: "timeout",
    });
    await insert(sql, {
      id: "photo/fail",
      source: "krasno_online",
      title: "Снимок не очистился",
      body: "Городская новость со снимком, который чистка не приняла.",
      rewritten: "Снимок остался исходным.",
      at: "2026-12-25T07:00:00+03:00",
      image: "https://cdn.example/photo.jpg",
      imageState: "failed",
      imageError: "401 unauthorized",
    });
    await insert(sql, {
      id: "live/riamo",
      source: "riamo",
      title: "Районные новости",
      body: "В Красноармейске открыли каток у городского парка.",
      rewritten: "В городе открыли каток.",
      at: "2026-12-25T08:50:00+03:00",
    });

    const monitoring = await readAdminMonitoring({
      sql,
      now,
      catalog: CATALOG,
      digest: digestOf("2026-12-25T09:50:00+03:00", [
        { id: "kraftyou", title: "Красноармейский Крафт", ok: true },
        { id: "krasno_online", title: "Krasno Online", ok: true },
        { id: "riamo", title: "РИАМО — тег «Красноармейск»", ok: true },
      ]),
      llm: { enabled: true, lastRunAt: "2026-12-25T09:40:00+03:00", lastError: "finish=length bytes=800 cut off" },
      images: {
        cfEnabled: true,
        cfLastError: "401 unauthorized",
        cfLastErrorAt: "2026-12-25T09:30:00+03:00",
        cfLastOkAt: "2026-12-25T08:00:00+03:00",
      },
    });

    const summary = await readAdminSummary({ sql, now, city: null });
    const photos = await readPhotoLedger(sql, { tab: "all" });
    assert.equal(summary.errors24h.posts, 1);
    assert.equal(summary.errors24h.photos, photos.counts.failed);
    assert.equal(photos.counts.failed, 2);
    assert.equal(monitoring.health.find((card) => card.id === "rewrite")?.status, "error");
    assert.equal(monitoring.health.find((card) => card.id === "photos")?.status, "error");
    assert.equal(monitoring.attention.find((item) => item.id === "posts-failed")?.href, MONITOR_LINKS.notPublished);
    assert.equal(monitoring.attention.find((item) => item.id === "posts-failed")?.count, summary.errors24h.posts);
    assert.equal(monitoring.attention.find((item) => item.id === "photos-failed")?.href, MONITOR_LINKS.photosFailed);
    assert.equal(monitoring.attention.find((item) => item.id === "photos-failed")?.count, photos.counts.failed);
    assert.ok(monitoring.failures.some((item) => item.reason.includes("DeepSeek")));
    assert.ok(monitoring.failures.some((item) => item.reason.includes("время ожидания Cloudflare")));
    assert.ok(monitoring.failures.some((item) => item.reason.includes("ключ доступа")));
    assert.match(monitoring.health.find((card) => card.id === "photos")?.detail ?? "", /Cloudflare отклонил ключ доступа/);
    assert.equal(monitoring.calm, false);
    assert.doesNotMatch(JSON.stringify(monitoring.failures), /401|timeout|finish=length/i);
  } finally {
    bindAdminSql(null);
    bindPhotoSql(null);
    await pg.close();
  }
});

test("queued post older than an hour is treated as stuck", async () => {
  const { pg, sql } = await db();
  try {
    const now = Date.parse("2026-12-25T10:00:00+03:00");
    await insert(sql, {
      id: "live/ok",
      title: "Готовый материал",
      body: "Во дворе на Чкалова снова горит фонарь у арки.",
      rewritten: "Во дворе снова горит фонарь.",
      at: "2026-12-25T09:40:00+03:00",
    });
    await insert(sql, {
      id: "wait/fresh",
      source: "krasno_online",
      title: "Только что пришёл",
      body: "Свежий текст, который ещё ждёт обычную редактуру.",
      at: "2026-12-25T09:30:00+03:00",
    });
    await insert(sql, {
      id: "wait/stuck",
      source: "riamo",
      title: "Давно ждёт",
      body: "Материал лежит в очереди уже больше часа без попыток.",
      at: "2026-12-25T08:20:00+03:00",
      attempts: 0,
    });

    const monitoring = await readAdminMonitoring({
      sql,
      now,
      catalog: CATALOG,
      digest: digestOf("2026-12-25T09:50:00+03:00", [
        { id: "kraftyou", title: "Красноармейский Крафт", ok: true },
        { id: "krasno_online", title: "Krasno Online", ok: true },
        { id: "riamo", title: "РИАМО — тег «Красноармейск»", ok: true },
      ]),
      llm: LLM_OK,
      images: IMAGES_OK,
    });

    const summary = await readAdminSummary({ sql, now, city: null });
    const posts = await listAdminPosts({ tab: "queued" });
    assert.equal(summary.queued.posts, 2);
    assert.equal(posts.counts.queued, 2);
    assert.equal(monitoring.health.find((card) => card.id === "rewrite")?.status, "error");
    assert.match(monitoring.health.find((card) => card.id === "rewrite")?.detail ?? "", /В очереди 2/);
    assert.match(monitoring.health.find((card) => card.id === "rewrite")?.detail ?? "", /Зависли дольше часа: 1/);
    const stuck = monitoring.attention.find((item) => item.id === "posts-stuck");
    assert.equal(stuck?.count, 1);
    assert.equal(stuck?.href, MONITOR_LINKS.queued);
    assert.equal(monitoring.attention.some((item) => item.id === "posts-failed"), false);
  } finally {
    bindAdminSql(null);
    bindPhotoSql(null);
    await pg.close();
  }
});

test("source table lists every active feed with calm availability", async () => {
  const { pg, sql } = await db();
  try {
    const now = Date.parse("2026-12-25T10:00:00+03:00");
    await insert(sql, {
      id: "live/kraft",
      title: "Свежий Крафт",
      body: "Во дворе на Чкалова снова горит фонарь у арки.",
      rewritten: "Во дворе снова горит фонарь.",
      at: "2026-12-25T09:40:00+03:00",
    });
    await insert(sql, {
      id: "live/online-old",
      source: "krasno_online",
      title: "Вчерашний Online",
      body: "Вчера канал писал про городской каток у парка.",
      rewritten: "Вчера открыли каток.",
      at: "2026-12-23T18:00:00+03:00",
    });

    const monitoring = await readAdminMonitoring({
      sql,
      now,
      catalog: CATALOG,
      digest: digestOf("2026-12-25T09:50:00+03:00", [
        { id: "kraftyou", title: "Красноармейский Крафт", ok: true },
        { id: "krasno_online", title: "Krasno Online", ok: true },
        { id: "riamo", title: "РИАМО — тег «Красноармейск»", ok: false, note: "HTTP 503" },
      ]),
      llm: LLM_OK,
      images: IMAGES_OK,
    });

    assert.equal(monitoring.sources.length, 3);
    assert.deepEqual(
      monitoring.sources.map((source) => source.id),
      ["kraftyou", "krasno_online", "riamo"],
    );
    const kraft = monitoring.sources.find((source) => source.id === "kraftyou");
    const online = monitoring.sources.find((source) => source.id === "krasno_online");
    const riamo = monitoring.sources.find((source) => source.id === "riamo");
    assert.equal(kraft?.statusLabel, "Работает");
    assert.equal(kraft?.published24h, 1);
    assert.match(kraft?.lastPostLabel ?? "", /минут назад/);
    assert.equal(online?.statusLabel, "Нет новых постов");
    assert.equal(online?.published24h, 0);
    assert.equal(riamo?.statusLabel, "Ошибка загрузки");
    assert.equal(riamo?.lastPostLabel, "Постов ещё не было");
    assert.equal(monitoring.health.find((card) => card.id === "collect")?.status, "warn");
    const broken = monitoring.attention.find((item) => item.id === "sources-broken");
    assert.equal(broken?.count, 2);
    assert.equal(broken?.href, MONITOR_LINKS.sources);
    assert.equal(catalogSources().length >= 3, true);
    assert.ok(catalogSources().every((source) => source.id && source.title));
  } finally {
    bindAdminSql(null);
    bindPhotoSql(null);
    await pg.close();
  }
});

test("monitoring api stays closed without a session", async () => {
  const previous = process.env.ADMIN_PASSWORD;
  process.env.ADMIN_PASSWORD = "desk-secret";
  try {
    const closed = await handleAdminMonitoring(new Request("http://local/api/admin/monitoring"));
    assert.equal(closed.status, 401);
    const cookie = `ks_admin=${encodeURIComponent(signAdminSession("desk-secret"))}`;
    const open = await handleAdminMonitoring(new Request("http://local/api/admin/monitoring", { headers: { cookie } }));
    assert.equal(open.status, 200);
    assert.equal(open.headers.get("cache-control"), "no-store");
    const payload = (await open.json()) as { health: unknown[]; calmLine: string };
    assert.equal(payload.health.length, 3);
    assert.equal(payload.calmLine, "Всё работает штатно, вмешательство не требуется");
  } finally {
    if (previous === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = previous;
  }
});
