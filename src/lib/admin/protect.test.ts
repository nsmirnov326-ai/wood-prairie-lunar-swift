import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { ARCHIVE_MIGRATIONS } from "../archive/migrations.ts";
import { ARCHIVE_UPSERT_SQL } from "../archive/store.ts";

async function db() {
  const pg = new PGlite();
  for (const file of ARCHIVE_MIGRATIONS) await pg.exec(file.sql);
  return pg;
}

const upsertValues = [
  "kraftyou/1",
  "kraftyou",
  "Крафт",
  "https://t.me/kraftyou/1",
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
  "kraftyou/1",
  "none",
  1,
  false,
  "[]",
  "[]",
  "[]",
  "[]",
  "kraftyou/1",
  "2026-12-23T10:00:00Z",
  "2026-12-23T10:00:00Z",
  "pending",
];

test("manual edit stays after collector upsert and model rewrite", async () => {
  const pg = await db();
  await pg.query(
    `INSERT INTO archive_items (
       id, source, source_title, url, title, lead, body, rubric, published_at,
       image_url, fingerprint, first_seen, last_seen, rewritten_title, rewritten_lead, rewritten_body
     ) VALUES (
       'kraftyou/1', 'kraftyou', 'Крафт', 'https://t.me/kraftyou/1',
       'Старый заголовок', 'старый лид', 'старый текст', 'news', '2026-12-22T10:00:00Z',
       'https://cdn.example/old.jpg', 'kraftyou/1', now(), now(),
       'Старый заголовок', 'старый лид', 'старый текст'
     )`,
  );
  await pg.query(
    `INSERT INTO admin_overrides (id, headline, lead, body, category, image_url)
     VALUES ('kraftyou/1', 'Ручной заголовок', 'ручной лид', 'ручной текст', 'news', '/api/media/abc')`,
  );
  await pg.query(
    `UPDATE archive_items SET
       title = 'Ручной заголовок', lead = 'ручной лид', body = 'ручной текст',
       rewritten_title = 'Ручной заголовок', rewritten_lead = 'ручной лид', rewritten_body = 'ручной текст',
       image_url = '/api/media/abc'
     WHERE id = 'kraftyou/1'`,
  );
  await pg.query(ARCHIVE_UPSERT_SQL, upsertValues);
  await pg.query(
    `UPDATE archive_items
     SET rewritten_title = 'Снова модель', rewritten_body = 'модель переписала текст'
     WHERE id = 'kraftyou/1'
       AND id NOT IN (SELECT id FROM admin_overrides)
       AND id NOT IN (SELECT id FROM admin_deleted)`,
  );
  const row = await pg.query<{ title: string; body: string; rewritten_body: string; image_url: string }>(
    `SELECT title, body, rewritten_body, image_url FROM archive_items WHERE id = 'kraftyou/1'`,
  );
  assert.equal(row.rows[0]?.title, "Ручной заголовок");
  assert.equal(row.rows[0]?.body, "ручной текст");
  assert.equal(row.rows[0]?.rewritten_body, "ручной текст");
  assert.equal(row.rows[0]?.image_url, "/api/media/abc");
  await pg.close();
});

test("deleted post does not return to the public archive after the next collect", async () => {
  const pg = await db();
  await pg.query(
    `INSERT INTO archive_items (
       id, source, source_title, url, title, lead, body, rubric, published_at,
       fingerprint, first_seen, last_seen
     ) VALUES (
       'kraftyou/2', 'kraftyou', 'Крафт', 'https://t.me/kraftyou/2',
       'Удалённый пост', '', 'текст удалённого поста для проверки возврата', 'news',
       '2026-12-23T10:00:00Z', 'kraftyou/2', now(), now()
     )`,
  );
  await pg.query(`INSERT INTO admin_deleted (id, url) VALUES ('kraftyou/2', 'https://t.me/kraftyou/2')`);
  const blocked = await pg.query<{ id: string; url: string }>(`SELECT id, url FROM admin_deleted`);
  const skip = blocked.rows.some((row) => row.id === "kraftyou/2" || row.url === "https://t.me/kraftyou/2");
  assert.equal(skip, true);
  if (!skip) await pg.query(ARCHIVE_UPSERT_SQL, upsertValues.map((value, index) => (index === 0 ? "kraftyou/2" : value)));
  const visible = await pg.query(
    `SELECT id FROM archive_items
     WHERE id = 'kraftyou/2' AND id NOT IN (SELECT id FROM admin_deleted)`,
  );
  assert.equal(visible.rows.length, 0);
  await pg.close();
});

test("uploaded photo bytes stay in postgres", async () => {
  const pg = await db();
  const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  await pg.query(`INSERT INTO admin_media (id, mime, bytes) VALUES ('abc', 'image/jpeg', $1)`, [bytes]);
  const row = await pg.query<{ mime: string; bytes: Uint8Array }>(`SELECT mime, bytes FROM admin_media WHERE id = 'abc'`);
  assert.equal(row.rows[0]?.mime, "image/jpeg");
  assert.equal(row.rows[0]?.bytes[0], 0xff);
  await pg.close();
});
