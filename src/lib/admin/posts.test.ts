import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { ARCHIVE_MIGRATIONS } from "../archive/migrations.ts";
import { bindAdminSql, type SqlClient } from "./sql.ts";
import { handleAdminPosts } from "./http.ts";
import { signAdminSession } from "./session.ts";
import { listAdminPosts, publishAdminPost, readAdminPost, retryAdminRewrite, runNowAdminRewrite } from "./posts.ts";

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
  return { pg, sql };
}

async function insert(
  sql: SqlClient,
  row: {
    id: string;
    source?: string;
    title: string;
    body: string;
    rewritten?: string | null;
    hidden?: string | null;
    attempts?: number;
    imageState?: string | null;
    at?: string;
  },
) {
  await sql.query(
    `INSERT INTO archive_items (
       id, source, source_title, url, title, lead, body, rubric, published_at,
       fingerprint, first_seen, last_seen, rewritten_body, hidden_reason, rewrite_attempts, image_clean_state
     ) VALUES ($1, $2, $3, $4, $5, '', $6, 'news', COALESCE($11::timestamptz, now()), $1, COALESCE($11::timestamptz, now()), COALESCE($11::timestamptz, now()), $7, $8, $9, $10)`,
    [
      row.id,
      row.source ?? "kraftyou",
      row.source === "krasno" ? "Красноармейск Сегодня" : "Крафт",
      `https://t.me/${row.id}`,
      row.title,
      row.body,
      row.rewritten ?? null,
      row.hidden ?? null,
      row.attempts ?? 0,
      row.imageState ?? "none",
      row.at ?? null,
    ],
  );
}

test("listAdminPosts tabs and counts follow the public site", async () => {
  const { pg, sql } = await db();
  try {
    await insert(sql, {
      id: "live/1",
      title: "На сайте",
      body: "Городская новость про двор и фонарь у арки.",
      rewritten: "Во дворе снова горит фонарь.",
      imageState: "ok",
    });
    await insert(sql, {
      id: "wait/1",
      title: "Ждёт модель",
      body: "Во дворе на Чкалова починили фонарь у арки дома.",
    });
    await insert(sql, {
      id: "fail/1",
      title: "Сбой редактуры",
      body: "Длинный текст городской новости, который модель не разобрала.",
      hidden: "failed",
      attempts: 3,
    });
    await insert(sql, {
      id: "hide/1",
      title: "Чужой город",
      body: "Новость соседнего города, которую редактура скрыла.",
      rewritten: "Скрытый пересказ.",
      hidden: "other_town",
    });
    const published = await listAdminPosts({ tab: "published" });
    assert.deepEqual(
      published.items.map((item) => item.id),
      ["live/1"],
    );
    assert.equal(published.items[0]?.statusLabel, "На сайте");
    assert.equal(published.counts.published, 1);
    assert.equal(published.counts.queued, 1);
    assert.equal(published.counts.not_published, 2);
    assert.equal(published.counts.all, 4);
    const missed = await listAdminPosts({ tab: "not_published" });
    assert.equal(missed.items.length, 2);
    assert.ok(missed.items.every((item) => item.status === "not_published"));
    assert.ok(missed.items.some((item) => item.statusReason?.includes("DeepSeek")));
    const queued = await listAdminPosts({ tab: "queued" });
    assert.deepEqual(
      queued.items.map((item) => item.id),
      ["wait/1"],
    );
    const all = await listAdminPosts({ tab: "all" });
    assert.equal(all.items.length, 4);
  } finally {
    bindAdminSql(null);
    await pg.close();
  }
});

test("retry_llm clears hidden_reason and rewrite_attempts", async () => {
  const { pg, sql } = await db();
  try {
    await insert(sql, {
      id: "fail/2",
      title: "Сбой",
      body: "Текст, который не прошёл редактуру DeepSeek после трёх попыток.",
      hidden: "failed",
      attempts: 3,
    });
    await retryAdminRewrite("fail/2");
    const row = await sql.query<{ hidden_reason: string | null; rewrite_attempts: number; rewritten_body: string | null }>(
      `SELECT hidden_reason, rewrite_attempts, rewritten_body FROM archive_items WHERE id = 'fail/2'`,
    );
    assert.equal(row.rows[0]?.hidden_reason, null);
    assert.equal(Number(row.rows[0]?.rewrite_attempts), 0);
    assert.equal(row.rows[0]?.rewritten_body, null);
    const queued = await listAdminPosts({ tab: "queued" });
    assert.equal(queued.items[0]?.id, "fail/2");
  } finally {
    bindAdminSql(null);
    await pg.close();
  }
});

test("manual publish clears hidden_reason so the post is public", async () => {
  const { pg, sql } = await db();
  try {
    await insert(sql, {
      id: "fail/3",
      title: "Скрытый",
      body: "Исходный текст, который редактор публикует вручную.",
      hidden: "failed",
      attempts: 3,
    });
    await publishAdminPost({
      id: "fail/3",
      headline: "Ручной заголовок",
      lead: "Лид",
      body: "Редактор опубликовал этот текст вручную.",
      category: "news",
    });
    const row = await sql.query<{ hidden_reason: string | null; rewritten_body: string | null }>(
      `SELECT hidden_reason, rewritten_body FROM archive_items WHERE id = 'fail/3'`,
    );
    assert.equal(row.rows[0]?.hidden_reason, null);
    assert.equal(row.rows[0]?.rewritten_body, "Редактор опубликовал этот текст вручную.");
    const post = await readAdminPost("fail/3");
    assert.equal(post?.status, "published");
    const published = await listAdminPosts({ tab: "published" });
    assert.equal(published.items[0]?.id, "fail/3");
    const live = await sql.query<{ id: string }>(
      `SELECT id FROM archive_items
       WHERE id = 'fail/3'
         AND id NOT IN (SELECT id FROM admin_deleted)
         AND COALESCE(hidden_reason, '') = ''
         AND (source = 'krasno' OR id IN (SELECT id FROM admin_overrides) OR COALESCE(rewritten_body, '') <> '')`,
    );
    assert.equal(live.rows[0]?.id, "fail/3");
  } finally {
    bindAdminSql(null);
    await pg.close();
  }
});

test("run_now clears a queued post older than a day and starts DeepSeek", async () => {
  const { pg, sql } = await db();
  const previous = process.env.ADMIN_PASSWORD;
  process.env.ADMIN_PASSWORD = "desk-secret";
  try {
    await insert(sql, {
      id: "queue/old",
      title: "Старая очередь",
      body: "Текст городской новости, которая застряла в очереди после редеплоя.",
      at: "2026-12-20T10:00:00Z",
    });
    const queued = await listAdminPosts({ tab: "queued" });
    assert.equal(queued.items[0]?.id, "queue/old");
    await runNowAdminRewrite("queue/old");
    const reset = await sql.query<{ hidden_reason: string | null; rewrite_attempts: number }>(
      `SELECT hidden_reason, rewrite_attempts FROM archive_items WHERE id = 'queue/old'`,
    );
    assert.equal(reset.rows[0]?.hidden_reason, null);
    assert.equal(Number(reset.rows[0]?.rewrite_attempts), 0);

    await sql.query(`UPDATE archive_items SET rewrite_attempts = 2 WHERE id = 'queue/old'`);
    const cookie = `ks_admin=${encodeURIComponent(signAdminSession("desk-secret"))}`;
    const started = Date.now();
    const response = await handleAdminPosts(
      new Request("http://local/api/admin/posts", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ action: "run_now", id: "queue/old" }),
      }),
    );
    assert.equal(response.status, 200);
    assert.ok(Date.now() - started < 5000);
    const after = await sql.query<{ hidden_reason: string | null; rewrite_attempts: number }>(
      `SELECT hidden_reason, rewrite_attempts FROM archive_items WHERE id = 'queue/old'`,
    );
    assert.equal(after.rows[0]?.hidden_reason, null);
    assert.equal(Number(after.rows[0]?.rewrite_attempts), 0);
    const denied = await handleAdminPosts(
      new Request("http://local/api/admin/posts", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ action: "run_now", id: "missing/1" }),
      }),
    );
    assert.equal(denied.status, 400);
  } finally {
    bindAdminSql(null);
    if (previous === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = previous;
    await pg.close();
  }
});

test("admin post detail returns original, clean, and processing metadata", async () => {
  const { pg, sql } = await db();
  const previous = process.env.ADMIN_PASSWORD;
  process.env.ADMIN_PASSWORD = "desk-secret";
  const original =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const clean =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  try {
    await sql.query(
      `INSERT INTO archive_items (
         id, source, source_title, url, title, lead, body, rubric, published_at,
         image_url, fingerprint, first_seen, last_seen, rewritten_body, image_clean_state,
         image_original, image_clean, image_show, image_cleaned_at, image_clean_note
       ) VALUES (
         'photo/1', 'kraftyou', 'Крафт', 'https://t.me/photo/1', 'Двор', '', 'Во дворе поставили лавку.',
         'news', '2026-12-29T08:00:00Z', $1, 'photo/1', '2026-12-29T08:00:00Z', '2026-12-29T08:00:00Z',
         'Во дворе поставили лавку.', 'ok', $1, $2, 'clean', '2026-12-29T08:45:00Z',
         'Обрезана нижняя плашка + очистка и улучшение Cloudflare'
       )`,
      [original, clean],
    );
    const stored = await sql.query<{
      image_original: string;
      image_clean: string;
      image_cleaned_at: Date | string;
      image_clean_note: string;
    }>(`SELECT image_original, image_clean, image_cleaned_at, image_clean_note FROM archive_items WHERE id = 'photo/1'`);
    assert.equal(stored.rows[0]?.image_original, original);
    assert.equal(stored.rows[0]?.image_clean, clean);
    assert.notEqual(stored.rows[0]?.image_original, stored.rows[0]?.image_clean);
    assert.equal(stored.rows[0]?.image_clean_note, "Обрезана нижняя плашка + очистка и улучшение Cloudflare");

    const post = await readAdminPost("photo/1");
    assert.equal(post?.imageCleanState, "ok");
    assert.match(post?.imageOriginal ?? "", /side=original/);
    assert.match(post?.imageClean ?? "", /side=clean/);
    assert.equal(post?.imageCleanedAt, "2026-12-29T08:45:00.000Z");
    assert.equal(post?.imageCleanNote, "Обрезана нижняя плашка + очистка и улучшение Cloudflare");
    assert.equal((post?.imageOriginal ?? "").includes("base64"), false);
    assert.equal((post?.imageClean ?? "").includes("base64"), false);

    const cookie = `ks_admin=${encodeURIComponent(signAdminSession("desk-secret"))}`;
    const response = await handleAdminPosts(
      new Request("http://local/api/admin/posts?id=photo/1", { headers: { cookie } }),
    );
    assert.equal(response.status, 200);
    const payload = (await response.json()) as {
      item: {
        imageOriginal: string | null;
        imageClean: string | null;
        imageCleanedAt: string | null;
        imageCleanNote: string | null;
      };
    };
    assert.match(payload.item.imageOriginal ?? "", /\/api\/admin\/photos\/image\?/);
    assert.match(payload.item.imageClean ?? "", /side=clean/);
    assert.equal(payload.item.imageCleanedAt, "2026-12-29T08:45:00.000Z");
    assert.equal(payload.item.imageCleanNote, "Обрезана нижняя плашка + очистка и улучшение Cloudflare");
  } finally {
    bindAdminSql(null);
    if (previous === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = previous;
    await pg.close();
  }
});
