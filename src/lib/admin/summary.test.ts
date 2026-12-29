import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { ARCHIVE_MIGRATIONS } from "../archive/migrations.ts";
import { bindAdminSql, type SqlClient } from "./sql.ts";
import { handleAdminSummary } from "./http.ts";
import { signAdminSession } from "./session.ts";
import { listAdminPosts } from "./posts.ts";
import { bindPhotoSql, readPhotoLedger } from "../photos/ledger.ts";
import {
  cityFromPages,
  emptyAdminSummary,
  readAdminSummary,
  SUMMARY_LINKS,
} from "./summary.ts";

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
    title: string;
    body: string;
    rubric?: string;
    at: string;
    rewritten?: string | null;
    hidden?: string | null;
    attempts?: number;
    image?: string | null;
    imageState?: string | null;
    category?: string | null;
  },
) {
  await sql.query(
    `INSERT INTO archive_items (
       id, source, source_title, url, title, lead, body, rubric, published_at,
       fingerprint, first_seen, last_seen, rewritten_body, hidden_reason, rewrite_attempts,
       image_url, image_clean_state
     ) VALUES ($1, $2, $3, $4, $5, '', $6, $7, $8, $1, $8, $8, $9, $10, $11, $12, $13)`,
    [
      row.id,
      row.source ?? "kraftyou",
      row.source === "krasno" ? "Красноармейск Сегодня" : "Крафт",
      `https://t.me/${row.id}`,
      row.title,
      row.body,
      row.rubric ?? "news",
      row.at,
      row.rewritten ?? null,
      row.hidden ?? null,
      row.attempts ?? 0,
      row.image ?? null,
      row.imageState ?? (row.image ? "pending" : "none"),
    ],
  );
  if (row.category) {
    await sql.query(
      `INSERT INTO admin_overrides (id, headline, lead, body, category)
       VALUES ($1, $2, '', $3, $4)`,
      [row.id, row.title, row.body, row.category],
    );
  }
}

test("empty database returns zeros, quiet city and working links", async () => {
  const { pg, sql } = await db();
  try {
    const now = Date.parse("2026-12-25T10:00:00+03:00");
    const summary = await readAdminSummary({ sql, now, city: null });
    const empty = emptyAdminSummary(now);
    assert.equal(summary.day, "2026-12-25");
    assert.equal(summary.publishedToday.total, 0);
    assert.equal(summary.queued.posts, 0);
    assert.equal(summary.queued.photos, 0);
    assert.equal(summary.notPublished.total, 0);
    assert.equal(summary.errors24h.posts, 0);
    assert.equal(summary.errors24h.photos, 0);
    assert.deepEqual(summary.recent, []);
    assert.equal(summary.city.empty, true);
    assert.equal(summary.publishedToday.href, SUMMARY_LINKS.published);
    assert.equal(summary.queued.href, "/admin/posts?tab=queued");
    assert.equal(summary.queued.photosHref, "/admin/photos?tab=pending");
    assert.equal(summary.notPublished.href, "/admin/posts?tab=not_published");
    assert.equal(summary.errors24h.postsHref, "/admin/posts?tab=not_published");
    assert.equal(summary.errors24h.photosHref, "/admin/photos?tab=failed");
    assert.equal(summary.links.allPosts, "/admin/posts?tab=all");
    assert.equal(summary.links.city, "/admin/status");
    assert.deepEqual(summary.links, empty.links);
  } finally {
    bindAdminSql(null);
    bindPhotoSql(null);
    await pg.close();
  }
});

test("summary counters match public status, photo ledger and Moscow day", async () => {
  const { pg, sql } = await db();
  try {
    const now = Date.parse("2026-12-25T10:00:00+03:00");
    await insert(sql, {
      id: "live/news",
      title: "Утренние новости",
      body: "Во дворе на Чкалова снова горит фонарь у арки.",
      rewritten: "Во дворе снова горит фонарь.",
      at: "2026-12-25T07:10:00+03:00",
      image: "https://cdn.example/news.jpg",
      imageState: "ok",
    });
    await insert(sql, {
      id: "live/afisha",
      title: "Ёлка в доме культуры",
      body: "Детский праздник в городском доме культуры.",
      rewritten: "В доме культуры пройдёт ёлка.",
      rubric: "afisha",
      at: "2026-12-24T21:05:00Z",
    });
    await insert(sql, {
      id: "live/water",
      title: "Не будет воды",
      body: "На улице Чкалова отключат холодную воду.",
      rewritten: "На Чкалова отключат воду.",
      rubric: "water",
      at: "2026-12-25T08:00:00+03:00",
      image: "https://cdn.example/water.jpg",
      imageState: "pending",
    });
    await insert(sql, {
      id: "live/yesterday",
      title: "Вчерашняя новость",
      body: "Материал вышел вчера вечером по Москве.",
      rewritten: "Вчерашний готовый текст.",
      at: "2026-12-24T20:30:00Z",
    });
    await insert(sql, {
      id: "wait/1",
      title: "Ждёт модель",
      body: "Во дворе на Чкалова починили фонарь у арки дома.",
      at: "2026-12-25T09:00:00+03:00",
      image: "https://cdn.example/wait.jpg",
      imageState: "pending",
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
    });
    await insert(sql, {
      id: "fail/old",
      title: "Старый сбой",
      body: "Ошибка редактуры случилась больше суток назад.",
      hidden: "failed",
      attempts: 3,
      at: "2026-12-23T10:00:00+03:00",
    });
    await insert(sql, {
      id: "hide/1",
      title: "Чужой город",
      body: "Новость соседнего города, которую редактура скрыла.",
      rewritten: "Скрытый пересказ.",
      hidden: "other_town",
      at: "2026-12-25T05:00:00+03:00",
    });
    await insert(sql, {
      id: "manual/1",
      source: "krasno",
      title: "Ручная заметка",
      body: "Редакция сама опубликовала короткую городскую заметку.",
      rubric: "news",
      category: "zhkh",
      at: "2026-12-25T09:30:00+03:00",
    });
    await sql.query(`INSERT INTO admin_deleted (id, url) VALUES ('gone/1', 'https://t.me/gone/1')`);
    await insert(sql, {
      id: "gone/1",
      title: "Удалённый",
      body: "Этот материал редакция уже убрала из архива.",
      rewritten: "Удалённый текст.",
      at: "2026-12-25T09:40:00+03:00",
      image: "https://cdn.example/gone.jpg",
      imageState: "failed",
    });

    const summary = await readAdminSummary({
      sql,
      now,
      city: cityFromPages({
        updatedAt: "2026-12-25T09:50:00+03:00",
        slots: {
          water: { state: "yes", line: "улица Чкалова" },
          power: { state: "no", line: "Свежих сообщений о свете нет" },
          road: { state: "no", line: "Свежих сообщений о дорогах нет" },
        },
      }),
    });

    assert.equal(summary.publishedToday.total, 4);
    assert.equal(summary.publishedToday.news, 1);
    assert.equal(summary.publishedToday.afisha, 1);
    assert.equal(summary.publishedToday.zhkh, 2);
    assert.equal(summary.publishedToday.transport, 0);

    const posts = await listAdminPosts({ tab: "all" });
    assert.equal(summary.queued.posts, posts.counts.queued);
    assert.equal(summary.notPublished.total, posts.counts.not_published);
    assert.equal(posts.counts.queued, 1);
    assert.equal(posts.counts.not_published, 3);

    const photos = await readPhotoLedger(sql, { tab: "all" });
    assert.equal(summary.queued.photos, photos.counts.pending);
    assert.equal(summary.errors24h.photos, photos.counts.failed);
    assert.equal(photos.counts.pending, 2);
    assert.equal(photos.counts.failed, 1);

    assert.equal(summary.errors24h.posts, 1);
    assert.equal(summary.recent.length, 9);
    assert.equal(summary.recent[0]?.id, "manual/1");
    assert.equal(summary.recent[0]?.href, "/admin/edit/manual%2F1");
    assert.equal(summary.recent[0]?.statusLabel, "На сайте");
    assert.equal(summary.recent[0]?.category, "zhkh");
    assert.ok(summary.recent.every((item) => item.id !== "gone/1"));
    assert.equal(summary.city.empty, false);
    assert.equal(summary.city.slots[0]?.line, "улица Чкалова");
    assert.equal(summary.notPublished.href, "/admin/posts?tab=not_published");
  } finally {
    bindAdminSql(null);
    bindPhotoSql(null);
    await pg.close();
  }
});

test("summary api stays closed without a session", async () => {
  const previous = process.env.ADMIN_PASSWORD;
  process.env.ADMIN_PASSWORD = "desk-secret";
  try {
    const closed = await handleAdminSummary(new Request("http://local/api/admin/summary"));
    assert.equal(closed.status, 401);
    const cookie = `ks_admin=${encodeURIComponent(signAdminSession("desk-secret"))}`;
    const open = await handleAdminSummary(new Request("http://local/api/admin/summary", { headers: { cookie } }));
    assert.equal(open.status, 200);
    assert.equal(open.headers.get("cache-control"), "no-store");
    const payload = (await open.json()) as { publishedToday: { total: number }; links: { allPosts: string } };
    assert.equal(typeof payload.publishedToday.total, "number");
    assert.equal(payload.links.allPosts, "/admin/posts?tab=all");
  } finally {
    if (previous === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = previous;
  }
});
