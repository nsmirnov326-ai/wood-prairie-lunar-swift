import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { ARCHIVE_MIGRATIONS } from "../archive/migrations.ts";
import {
  ARCHIVE_PUBLIC_WHERE,
  ARCHIVE_UPSERT_SQL,
  REWRITE_QUEUE_BASE,
  REWRITE_QUEUE_SELECT,
  SYNC_REWRITE_FAIL_SQL,
  SYNC_REWRITE_OK_SQL,
} from "../archive/store.ts";
import { photoCleanEligible } from "../photos/run.ts";
import { bindAdminSql, type SqlClient } from "./sql.ts";
import { handleAdminPosts } from "./http.ts";
import { signAdminSession } from "./session.ts";
import { listAdminPosts, publishAdminPost, readAdminPost, retryAdminRewrite, setManualHidden } from "./posts.ts";
import { classifyPublication } from "./status.ts";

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
    image?: string | null;
    imageState?: string | null;
    rubric?: string;
  },
) {
  await sql.query(
    `INSERT INTO archive_items (
       id, source, source_title, url, title, lead, body, rubric, published_at,
       fingerprint, first_seen, last_seen, rewritten_body, hidden_reason, rewrite_attempts,
       image_url, image_clean_state
     ) VALUES (
       $1, $2, $3, $4, $5, '', $6, $7, now(),
       $1, now(), now(), $8, $9, $10, $11, $12
     )`,
    [
      row.id,
      row.source ?? "kraftyou",
      row.source === "krasno" ? "Красноармейск Сегодня" : "Крафт",
      `https://t.me/${row.id}`,
      row.title,
      row.body,
      row.rubric ?? "news",
      row.rewritten ?? null,
      row.hidden ?? null,
      row.attempts ?? 0,
      row.image ?? null,
      row.imageState ?? "none",
    ],
  );
}

const upsertValues = [
  "kraftyou/live",
  "kraftyou",
  "Крафт",
  "https://t.me/kraftyou/live",
  "Новый заголовок сборщика",
  "новый лид",
  "новый текст сборщика, достаточно длинный для архива",
  "Пересказ модели",
  "лид модели",
  "текст модели",
  "news",
  "2026-12-23T10:00:00Z",
  null,
  null,
  null,
  null,
  null,
  "https://cdn.example/new.jpg",
  "kraftyou/live",
  "none",
  1,
  false,
  "[]",
  "[]",
  "[]",
  "[]",
  "kraftyou/live",
  "2026-12-23T10:00:00Z",
  "2026-12-23T10:00:00Z",
  "pending",
];

test("classifyPublication labels a manual hide as Скрыто вручную", () => {
  const view = classifyPublication({
    source: "kraftyou",
    title: "Фонарь",
    body: "Во дворе починили фонарь.",
    hiddenReason: "admin",
    rewrittenBody: "Готовый текст.",
    rewriteAttempts: 0,
    hasOverride: false,
  });
  assert.equal(view.status, "not_published");
  assert.equal(view.label, "Скрыто вручную");
  assert.equal(view.reason, "Скрыто вручную редакцией");
  assert.equal(view.tone, "hide");
});

test("manual hide removes a published post from the site and restore returns it", async () => {
  const { pg, sql } = await db();
  try {
    await insert(sql, {
      id: "live/hide",
      title: "На сайте",
      body: "Городская новость про двор и фонарь у арки.",
      rewritten: "Во дворе снова горит фонарь.",
      image: "https://cdn.example/live.jpg",
      imageState: "pending",
    });
    await insert(sql, {
      id: "krasno/afisha",
      source: "krasno",
      title: "Ёлка",
      body: "Приходите в дом культуры.",
      rewritten: "Приходите в дом культуры.",
      rubric: "afisha",
    });
    await insert(sql, {
      id: "zhkh/water",
      title: "Не будет воды",
      body: "На Чкалова отключат холодную воду.",
      rewritten: "На Чкалова отключат холодную воду.",
      rubric: "water",
    });

    const before = await listAdminPosts({ tab: "published" });
    assert.equal(before.counts.published, 3);

    await setManualHidden("live/hide", true);
    const hidden = await sql.query<{ hidden_reason: string | null; image_clean_state: string | null }>(
      `SELECT hidden_reason, image_clean_state FROM archive_items WHERE id = 'live/hide'`,
    );
    assert.equal(hidden.rows[0]?.hidden_reason, "admin");
    assert.equal(hidden.rows[0]?.image_clean_state, "none");

    const publicRows = await sql.query<{ id: string }>(`SELECT id FROM archive_items WHERE ${ARCHIVE_PUBLIC_WHERE}`);
    assert.equal(
      publicRows.rows.some((row) => row.id === "live/hide"),
      false,
    );
    const listed = await sql.query<{ id: string }>(
      `SELECT id FROM archive_items
       WHERE id NOT IN (SELECT id FROM admin_deleted)
         AND COALESCE(hidden_reason, '') = ''`,
    );
    assert.equal(
      listed.rows.some((row) => row.id === "live/hide"),
      false,
    );
    const queued = await sql.query<{ id: string }>(
      `${REWRITE_QUEUE_SELECT} WHERE id = 'live/hide' AND ${REWRITE_QUEUE_BASE}`,
    );
    assert.equal(queued.rows.length, 0);
    const photos = await sql.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM archive_items
       WHERE image_clean_state = 'pending'
         AND image_url IS NOT NULL
         AND COALESCE(rewritten_body, '') <> ''
         AND COALESCE(hidden_reason, '') = ''
         AND id NOT IN (SELECT id FROM admin_deleted)`,
    );
    assert.equal(photos.rows[0]?.n, 0);
    assert.equal(
      photoCleanEligible({ rewrittenBody: "Во дворе снова горит фонарь.", hiddenReason: "admin" }),
      false,
    );

    const missed = await listAdminPosts({ tab: "not_published" });
    assert.equal(missed.items[0]?.id, "live/hide");
    assert.equal(missed.items[0]?.statusLabel, "Скрыто вручную");
    assert.equal(missed.counts.published, 2);
    assert.equal(missed.counts.not_published, 1);

    await setManualHidden("krasno/afisha", true);
    await setManualHidden("zhkh/water", true);
    const afterHide = await listAdminPosts({ tab: "published" });
    assert.equal(afterHide.counts.published, 0);

    await setManualHidden("live/hide", false);
    const restored = await readAdminPost("live/hide");
    assert.equal(restored?.status, "published");
    assert.equal(restored?.hiddenReason, null);
    const live = await sql.query<{ id: string; image_clean_state: string | null }>(
      `SELECT id, image_clean_state FROM archive_items WHERE id = 'live/hide' AND ${ARCHIVE_PUBLIC_WHERE}`,
    );
    assert.equal(live.rows[0]?.id, "live/hide");
    assert.equal(live.rows[0]?.image_clean_state, "pending");
  } finally {
    bindAdminSql(null);
    await pg.close();
  }
});

test("collector upsert and DeepSeek sync never clear a manual hide", async () => {
  const { pg, sql } = await db();
  try {
    await insert(sql, {
      id: "kraftyou/live",
      title: "Старый заголовок",
      body: "Старый текст городской новости про двор.",
      rewritten: "Старый пересказ.",
      hidden: "admin",
      image: "https://cdn.example/old.jpg",
      imageState: "none",
    });
    await pg.query(ARCHIVE_UPSERT_SQL, upsertValues);
    const afterUpsert = await sql.query<{ hidden_reason: string | null; rewritten_body: string | null }>(
      `SELECT hidden_reason, rewritten_body FROM archive_items WHERE id = 'kraftyou/live'`,
    );
    assert.equal(afterUpsert.rows[0]?.hidden_reason, "admin");
    const keptRewrite = afterUpsert.rows[0]?.rewritten_body ?? null;

    await pg.query(SYNC_REWRITE_OK_SQL, [
      "kraftyou/live",
      "Новый заголовок модели",
      "новый лид модели",
      "news",
      "модель переписала текст и пытается вернуть пост на сайт",
      "publish",
      "",
    ]);
    await pg.query(SYNC_REWRITE_FAIL_SQL, ["kraftyou/live", 3, "failed"]);
    const afterSync = await sql.query<{
      hidden_reason: string | null;
      rewritten_body: string | null;
      rewrite_attempts: number;
    }>(`SELECT hidden_reason, rewritten_body, rewrite_attempts FROM archive_items WHERE id = 'kraftyou/live'`);
    assert.equal(afterSync.rows[0]?.hidden_reason, "admin");
    assert.equal(afterSync.rows[0]?.rewritten_body, keptRewrite);
    assert.equal(Number(afterSync.rows[0]?.rewrite_attempts), 0);

    await assert.rejects(() => retryAdminRewrite("kraftyou/live"), /status/);
    const stillHidden = await sql.query<{ hidden_reason: string | null }>(
      `SELECT hidden_reason FROM archive_items WHERE id = 'kraftyou/live'`,
    );
    assert.equal(stillHidden.rows[0]?.hidden_reason, "admin");
  } finally {
    bindAdminSql(null);
    await pg.close();
  }
});

test("saving a manually hidden post keeps it hidden until restore", async () => {
  const { pg, sql } = await db();
  try {
    await insert(sql, {
      id: "live/save",
      title: "На сайте",
      body: "Городская новость, которую редактор правит после скрытия.",
      rewritten: "Готовый текст.",
    });
    await setManualHidden("live/save", true);
    await publishAdminPost({
      id: "live/save",
      headline: "Правка скрытого текста",
      lead: "Лид",
      body: "Редактор сохранил правку, скрытие должно остаться.",
      category: "news",
    });
    const row = await sql.query<{ hidden_reason: string | null }>(
      `SELECT hidden_reason FROM archive_items WHERE id = 'live/save'`,
    );
    assert.equal(row.rows[0]?.hidden_reason, "admin");
    const post = await readAdminPost("live/save");
    assert.equal(post?.statusLabel, "Скрыто вручную");
  } finally {
    bindAdminSql(null);
    await pg.close();
  }
});

test("visibility endpoint requires an admin session and toggles hide", async () => {
  const { pg, sql } = await db();
  const previous = process.env.ADMIN_PASSWORD;
  process.env.ADMIN_PASSWORD = "desk-secret";
  try {
    await insert(sql, {
      id: "live/api",
      title: "На сайте",
      body: "Городская новость для проверки кнопки скрытия.",
      rewritten: "Готовый текст для сайта.",
    });
    const denied = await handleAdminPosts(
      new Request("http://local/api/admin/posts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "visibility", id: "live/api", hidden: true }),
      }),
    );
    assert.equal(denied.status, 401);

    const cookie = `ks_admin=${encodeURIComponent(signAdminSession("desk-secret"))}`;
    const hidden = await handleAdminPosts(
      new Request("http://local/api/admin/posts", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ action: "visibility", id: "live/api", hidden: true }),
      }),
    );
    assert.equal(hidden.status, 200);
    const afterHide = await readAdminPost("live/api");
    assert.equal(afterHide?.hiddenReason, "admin");
    assert.equal(afterHide?.statusLabel, "Скрыто вручную");

    const restored = await handleAdminPosts(
      new Request("http://local/api/admin/posts", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ action: "restore", id: "live/api" }),
      }),
    );
    assert.equal(restored.status, 200);
    const afterRestore = await readAdminPost("live/api");
    assert.equal(afterRestore?.status, "published");
    assert.equal(afterRestore?.hiddenReason, null);
  } finally {
    bindAdminSql(null);
    if (previous === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = previous;
    await pg.close();
  }
});
