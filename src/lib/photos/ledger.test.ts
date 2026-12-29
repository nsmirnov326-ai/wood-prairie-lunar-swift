import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { ARCHIVE_MIGRATIONS } from "../archive/migrations.ts";
import { cardsFromRows, type StoredArchiveRow } from "../archive/map.ts";
import { emptySnapshot } from "../llm/results.ts";
import { handleAdminPhotoImage, handleAdminPhotos } from "../admin/photos-http.ts";
import { signAdminSession } from "../admin/session.ts";
import {
  bindPhotoSql,
  readPhotoLedger,
  resetLedgerRetry,
  retryLedgerPhoto,
  setLedgerShow,
  type SqlClient,
} from "./ledger.ts";

const PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const CLEAN =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

async function db() {
  const pg = new PGlite();
  for (const file of ARCHIVE_MIGRATIONS) await pg.exec(file.sql);
  return pg;
}

function sqlOf(pg: PGlite): SqlClient {
  return {
    query: async <T extends Record<string, unknown> = Record<string, unknown>>(text: string, params?: unknown[]) => {
      const result = await pg.query(text, params);
      return { rows: result.rows as T[] };
    },
  };
}

async function seed(
  sql: SqlClient,
  row: {
    id: string;
    title: string;
    source?: string;
    sourceTitle?: string;
    at: string;
    state: string;
    attempts?: number;
    show?: string;
    error?: string | null;
    clean?: string | null;
    original?: string;
    cleanedAt?: string | null;
    cleanNote?: string | null;
  },
) {
  await sql.query(
    `INSERT INTO archive_items (
       id, source, source_title, url, title, lead, body, rubric, published_at,
       image_url, fingerprint, first_seen, last_seen, rewritten_title, rewritten_body,
       image_original, image_clean, image_show, image_clean_attempts, image_clean_state, image_clean_error,
       image_cleaned_at, image_clean_note
     ) VALUES (
       $1,$2,$3,$4,$5,'','текст новости для книжки фото','news',$6,
       $7,$1,$6,$6,$5,'готовый пересказ',
       $7,$8,$9,$10,$11,$12,$13,$14
     )`,
    [
      row.id,
      row.source ?? "kraftyou",
      row.sourceTitle ?? "Крафт",
      `https://t.me/${row.id}`,
      row.title,
      row.at,
      row.original ?? PIXEL,
      row.clean ?? null,
      row.show ?? "clean",
      row.attempts ?? 0,
      row.state,
      row.error ?? null,
      row.cleanedAt ?? null,
      row.cleanNote ?? null,
    ],
  );
}

function feedRow(partial: Partial<StoredArchiveRow> & Pick<StoredArchiveRow, "id" | "image_url">): StoredArchiveRow {
  return {
    source: "kraftyou",
    source_title: "Крафт",
    url: `https://t.me/${partial.id}`,
    title: "Двор",
    lead: "",
    body: "Во дворе поставили лавку.",
    rewritten_title: "Двор",
    rewritten_lead: "",
    rewritten_body: "Во дворе поставили лавку.",
    rubric: "news",
    published_at: "2026-12-20T10:00:00Z",
    event_date: null,
    event_time: null,
    venue: null,
    price: null,
    address: null,
    cluster_id: partial.id,
    dedup_stage: "none",
    dedup_score: 1,
    dedup_borderline: false,
    also_reported: [],
    outages: [],
    afisha: [],
    members: [],
    fingerprint: partial.id,
    first_seen: "2026-12-20T10:00:00Z",
    last_seen: "2026-12-20T10:00:00Z",
    ...partial,
  };
}

test("photo ledger counts tabs and keeps blobs out of the list payload", async () => {
  const pg = await db();
  const sql = sqlOf(pg);
  await seed(sql, { id: "p/pending", title: "Очередь у дома культуры", at: "2026-12-23T10:00:00Z", state: "pending" });
  await seed(sql, {
    id: "p/ok",
    title: "Очищенный двор",
    at: "2026-12-22T10:00:00Z",
    state: "ok",
    clean: CLEAN,
    attempts: 1,
    cleanedAt: "2026-12-29T08:45:00.000Z",
    cleanNote: "Очистка и улучшение качества Cloudflare",
  });
  await seed(sql, {
    id: "p/fail",
    title: "Постер концерта",
    at: "2026-12-21T10:00:00Z",
    state: "failed",
    attempts: 3,
    error: "Your output has been flagged",
  });
  await seed(sql, {
    id: "p/orig",
    title: "Старый снимок площади",
    at: "2026-12-20T10:00:00Z",
    state: "ok",
    clean: CLEAN,
    show: "original",
    attempts: 1,
  });
  await seed(sql, {
    id: "p/search",
    title: "Ремонт моста",
    sourceTitle: "РИАМО",
    at: "2026-12-19T10:00:00Z",
    state: "pending",
  });

  const all = await readPhotoLedger(sql, { tab: "all" });
  assert.equal(all.counts.all, 5);
  assert.equal(all.counts.pending, 2);
  assert.equal(all.counts.ok, 1);
  assert.equal(all.counts.failed, 1);
  assert.equal(all.counts.original, 1);
  assert.equal(all.items.length, 5);
  assert.equal(JSON.stringify(all).includes("base64"), false);
  assert.match(all.items[0]?.originalThumb ?? "", /^\/api\/admin\/photos\/image\?/);

  const pending = await readPhotoLedger(sql, { tab: "pending" });
  assert.deepEqual(
    pending.items.map((item) => item.id),
    ["p/pending", "p/search"],
  );
  const cleaned = await readPhotoLedger(sql, { tab: "ok" });
  assert.deepEqual(
    cleaned.items.map((item) => item.id),
    ["p/ok"],
  );
  assert.equal(cleaned.items[0]?.hasOriginal, true);
  assert.equal(cleaned.items[0]?.hasClean, true);
  assert.match(cleaned.items[0]?.originalThumb ?? "", /side=original/);
  assert.match(cleaned.items[0]?.cleanThumb ?? "", /side=clean/);
  assert.equal(cleaned.items[0]?.cleanedAt, "2026-12-29T08:45:00.000Z");
  assert.equal(cleaned.items[0]?.cleanNote, "Очистка и улучшение качества Cloudflare");
  const stored = await sql.query<{ image_original: string; image_clean: string; image_cleaned_at: Date | string; image_clean_note: string }>(
    `SELECT image_original, image_clean, image_cleaned_at, image_clean_note FROM archive_items WHERE id = 'p/ok'`,
  );
  assert.equal(stored.rows[0]?.image_original, PIXEL);
  assert.equal(stored.rows[0]?.image_clean, CLEAN);
  assert.notEqual(stored.rows[0]?.image_original, stored.rows[0]?.image_clean);
  assert.equal(stored.rows[0]?.image_clean_note, "Очистка и улучшение качества Cloudflare");
  const failed = await readPhotoLedger(sql, { tab: "failed" });
  assert.equal(failed.items[0]?.error, "Фильтр безопасности Cloudflare отклонил фото (часто на постерах и крупных лицах)");
  const original = await readPhotoLedger(sql, { tab: "original" });
  assert.deepEqual(
    original.items.map((item) => item.id),
    ["p/orig"],
  );
  const search = await readPhotoLedger(sql, { tab: "all", q: "РИАМО" });
  assert.equal(search.items.length, 1);
  assert.equal(search.items[0]?.id, "p/search");
  await pg.close();
});

test("switching clean and original changes the live feed photo", async () => {
  const pg = await db();
  const sql = sqlOf(pg);
  await seed(sql, {
    id: "p/live",
    title: "Сквер",
    at: "2026-12-22T10:00:00Z",
    state: "ok",
    clean: CLEAN,
    original: PIXEL,
  });
  const before = cardsFromRows(
    [feedRow({ id: "p/live", image_url: PIXEL, image_clean: CLEAN, image_show: "clean", image_clean_state: "ok" })],
    emptySnapshot(),
    Date.parse("2026-12-22T12:00:00Z"),
  );
  assert.equal(before[0]?.image, CLEAN);
  await setLedgerShow(sql, "p/live", "original");
  const stored = await sql.query<{ image_show: string }>(`SELECT image_show FROM archive_items WHERE id = 'p/live'`);
  assert.equal(stored.rows[0]?.image_show, "original");
  const after = cardsFromRows(
    [feedRow({ id: "p/live", image_url: PIXEL, image_clean: CLEAN, image_show: "original", image_clean_state: "ok" })],
    emptySnapshot(),
    Date.parse("2026-12-22T12:00:00Z"),
  );
  assert.equal(after[0]?.image, PIXEL);
  await pg.close();
});

test("retry resets attempts and state without waiting on Cloudflare", async () => {
  const pg = await db();
  const sql = sqlOf(pg);
  await seed(sql, {
    id: "p/retry",
    title: "Повтор",
    at: "2026-12-22T10:00:00Z",
    state: "failed",
    attempts: 3,
    error: "timeout",
  });
  bindPhotoSql(sql);
  const previous = process.env.ADMIN_PASSWORD;
  process.env.ADMIN_PASSWORD = "desk-secret";
  try {
    const started = Date.now();
    const cookie = `ks_admin=${encodeURIComponent(signAdminSession("desk-secret"))}`;
    const retried = await handleAdminPhotos(
      new Request("http://local/api/admin/photos", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ action: "retry", id: "p/retry" }),
      }),
    );
    assert.equal(retried.status, 200);
    assert.ok(Date.now() - started < 1000);
    const row = await sql.query<{ image_clean_state: string; image_clean_attempts: number; image_clean_error: string | null }>(
      `SELECT image_clean_state, image_clean_attempts, image_clean_error FROM archive_items WHERE id = 'p/retry'`,
    );
    assert.equal(row.rows[0]?.image_clean_state, "pending");
    assert.equal(row.rows[0]?.image_clean_attempts, 0);
    assert.equal(row.rows[0]?.image_clean_error, null);
    assert.equal(await retryLedgerPhoto(sql, "missing", false), false);
    await resetLedgerRetry(sql, "p/retry");
  } finally {
    bindPhotoSql(null);
    if (previous === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = previous;
    await pg.close();
  }
});

test("admin photos api stays closed without a session and serves thumbs with one", async () => {
  const pg = await db();
  const sql = sqlOf(pg);
  await seed(sql, {
    id: "p/thumb",
    title: "Кадр",
    at: "2026-12-22T10:00:00Z",
    state: "ok",
    clean: CLEAN,
  });
  bindPhotoSql(sql);
  const previous = process.env.ADMIN_PASSWORD;
  process.env.ADMIN_PASSWORD = "desk-secret";
  try {
    const closed = await handleAdminPhotos(new Request("http://local/api/admin/photos"));
    assert.equal(closed.status, 401);
    assert.equal(closed.headers.get("cache-control"), "no-store");
    const closedImage = await handleAdminPhotoImage(new Request("http://local/api/admin/photos/image?id=p/thumb&side=clean"));
    assert.equal(closedImage.status, 401);

    const cookie = `ks_admin=${encodeURIComponent(signAdminSession("desk-secret"))}`;
    const listed = await handleAdminPhotos(new Request("http://local/api/admin/photos?tab=ok", { headers: { cookie } }));
    assert.equal(listed.status, 200);
    assert.equal(listed.headers.get("cache-control"), "no-store");
    const payload = (await listed.json()) as {
      counts: { ok: number };
      items: { id: string; cleanThumb: string; originalThumb: string; cleanedAt: string | null; cleanNote: string | null }[];
    };
    assert.equal(payload.counts.ok, 1);
    assert.equal(payload.items[0]?.id, "p/thumb");
    assert.match(payload.items[0]?.originalThumb ?? "", /side=original/);
    assert.match(payload.items[0]?.cleanThumb ?? "", /side=clean/);
    assert.equal(JSON.stringify(payload).includes("base64"), false);

    const image = await handleAdminPhotoImage(
      new Request("http://local/api/admin/photos/image?id=p/thumb&side=original", { headers: { cookie } }),
    );
    assert.equal(image.status, 200);
    assert.equal(image.headers.get("cache-control"), "no-store");
    assert.match(image.headers.get("content-type") ?? "", /image\/png/);

    const shown = await handleAdminPhotos(
      new Request("http://local/api/admin/photos", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ action: "show", id: "p/thumb", show: "original" }),
      }),
    );
    assert.equal(shown.status, 200);
    const after = await sql.query<{ image_show: string }>(`SELECT image_show FROM archive_items WHERE id = 'p/thumb'`);
    assert.equal(after.rows[0]?.image_show, "original");
  } finally {
    bindPhotoSql(null);
    if (previous === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = previous;
    await pg.close();
  }
});
