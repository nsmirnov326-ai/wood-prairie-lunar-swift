import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { ARCHIVE_MIGRATIONS } from "../archive/migrations.ts";
import { ARCHIVE_UPSERT_SQL } from "../archive/store.ts";
import { afishaStillOn, moscowYmd } from "../afisha-window.ts";
import { readFileSync } from "node:fs";
import { outagesFor, rubricFor } from "./store.ts";

async function db() {
  const pg = new PGlite();
  for (const file of ARCHIVE_MIGRATIONS) await pg.exec(file.sql);
  return pg;
}

test("afisha and zhkh desk fields save and read back", async () => {
  const pg = await db();
  await pg.query(
    `INSERT INTO archive_items (
       id, source, source_title, url, title, lead, body, rubric, published_at,
       fingerprint, first_seen, last_seen, event_date, event_time, venue, address, price
     ) VALUES (
       'krasno/show', 'krasno', 'Красноармейск Сегодня', 'https://gdk.example/show',
       'Ёлка', 'для детей', 'Приходите в дом культуры.', 'afisha', now(),
       'krasno/show', now(), now(), '2026-12-27', '18:00', 'ГДК', 'улица Чкалова, 1', 'Бесплатно'
     )`,
  );
  await pg.query(
    `INSERT INTO archive_items (
       id, source, source_title, url, title, lead, body, rubric, published_at,
       fingerprint, first_seen, last_seen, address, outages
     ) VALUES (
       'krasno/water', 'krasno', 'Красноармейск Сегодня', 'https://krasno.local/krasno/water',
       'Не будет воды', '', 'На Чкалова отключат холодную воду.', 'water', now(),
       'krasno/water', now(), now(), 'улица Чкалова',
       '[{"type":"water","dates":[],"timeFrom":null,"timeTo":null,"places":["улица Чкалова"],"title":"Не будет воды"}]'::jsonb
     )`,
  );
  const show = await pg.query<{ event_date: string; venue: string; price: string; url: string }>(
    `SELECT to_char(event_date, 'YYYY-MM-DD') AS event_date, venue, price, url FROM archive_items WHERE id = 'krasno/show'`,
  );
  assert.equal(show.rows[0]?.event_date, "2026-12-27");
  assert.equal(show.rows[0]?.venue, "ГДК");
  assert.equal(show.rows[0]?.price, "Бесплатно");
  assert.equal(show.rows[0]?.url, "https://gdk.example/show");
  const water = await pg.query<{ rubric: string; address: string; outages: { type: string }[] }>(
    `SELECT rubric, address, outages FROM archive_items WHERE id = 'krasno/water'`,
  );
  assert.equal(water.rows[0]?.rubric, "water");
  assert.equal(water.rows[0]?.address, "улица Чкалова");
  assert.equal(water.rows[0]?.outages[0]?.type, "water");
  assert.equal(rubricFor("zhkh", "power"), "power");
  assert.equal(outagesFor({ category: "zhkh", zhkhKind: "heat", places: "Чкалова", headline: "Нет тепла" })[0] && true, true);
  await pg.close();
});

test("edited afisha fields stay after the collector upsert", async () => {
  const pg = await db();
  await pg.query(
    `INSERT INTO archive_items (
       id, source, source_title, url, title, lead, body, rubric, published_at,
       fingerprint, first_seen, last_seen, event_date, venue, price
     ) VALUES (
       'kraftyou/show', 'kraftyou', 'Крафт', 'https://t.me/kraftyou/show',
       'Старое', '', 'Текст события в доме культуры на Чкалова.', 'afisha', now(),
       'kraftyou/show', now(), now(), '2026-12-20', 'Старая площадка', '100'
     )`,
  );
  await pg.query(
    `INSERT INTO admin_overrides (id, headline, lead, body, category, event_date, venue, price, organizer_url)
     VALUES ('kraftyou/show', 'Ручная ёлка', '', 'Ручной текст события.', 'afisha', '2026-12-27', 'ГДК', 'Бесплатно', 'https://gdk.example/elka')`,
  );
  await pg.query(
    `UPDATE archive_items SET title = 'Ручная ёлка', event_date = '2026-12-27', venue = 'ГДК', price = 'Бесплатно',
            url = 'https://gdk.example/elka', rewritten_body = 'Ручной текст события.'
     WHERE id = 'kraftyou/show'`,
  );
  await pg.query(ARCHIVE_UPSERT_SQL, [
    "kraftyou/show",
    "kraftyou",
    "Крафт",
    "https://t.me/kraftyou/show",
    "Сборщик",
    "",
    "Новый текст сборщика про другое событие.",
    null,
    null,
    null,
    "afisha",
    "2026-12-23T10:00:00Z",
    "2026-12-21",
    "12:00",
    "Другая площадка",
    "500",
    "другой адрес",
    null,
    "kraftyou/show",
    "none",
    1,
    false,
    "[]",
    "[]",
    "[]",
    "[]",
    "kraftyou/show",
    "2026-12-23T10:00:00Z",
    "2026-12-23T10:00:00Z",
    "none",
  ]);
  const row = await pg.query<{ title: string; event_date: string; venue: string; price: string; url: string }>(
    `SELECT title, to_char(event_date, 'YYYY-MM-DD') AS event_date, venue, price, url FROM archive_items WHERE id = 'kraftyou/show'`,
  );
  assert.equal(row.rows[0]?.title, "Ручная ёлка");
  assert.equal(row.rows[0]?.event_date, "2026-12-27");
  assert.equal(row.rows[0]?.venue, "ГДК");
  assert.equal(row.rows[0]?.price, "Бесплатно");
  assert.equal(row.rows[0]?.url, "https://gdk.example/elka");
  await pg.close();
});

test("expired manual afisha is removed after Moscow midnight", async () => {
  const pg = await db();
  const before = Date.parse("2026-12-24T20:59:59Z");
  const after = Date.parse("2026-12-24T21:00:00Z");
  assert.equal(afishaStillOn("2026-12-24", null, before), true);
  assert.equal(afishaStillOn("2026-12-24", null, after), false);
  await pg.query(
    `INSERT INTO archive_items (
       id, source, source_title, url, title, lead, body, rubric, published_at,
       fingerprint, first_seen, last_seen, event_date
     ) VALUES
       ('krasno/today', 'krasno', 'Красноармейск Сегодня', '', 'Сегодня', '', 'Событие сегодня.', 'afisha', now(), 'krasno/today', now(), now(), $1),
       ('krasno/past', 'krasno', 'Красноармейск Сегодня', '', 'Вчера', '', 'Событие вчера.', 'afisha', now(), 'krasno/past', now(), now(), '2026-12-23')`,
    [moscowYmd(before)],
  );
  await pg.query(
    `DELETE FROM archive_items
     WHERE rubric = 'afisha' AND event_date IS NOT NULL AND event_date < $1::date`,
    [moscowYmd(before)],
  );
  const left = await pg.query<{ id: string }>(`SELECT id FROM archive_items ORDER BY id`);
  assert.deepEqual(
    left.rows.map((row) => row.id),
    ["krasno/today"],
  );
  await pg.close();
});

test("preview source switches to afisha and zhkh layouts", () => {
  const source = readFileSync(new URL("../../components/admin/preview.ts", import.meta.url), "utf8");
  assert.match(source, /input.category === "afisha"/);
  assert.match(source, /Площадка/);
  assert.match(source, /Подробности и регистрация/);
  assert.match(source, /input.category === "zhkh"/);
  assert.match(source, /Улицы и адреса/);
  assert.match(source, /water: "Вода"/);
});
