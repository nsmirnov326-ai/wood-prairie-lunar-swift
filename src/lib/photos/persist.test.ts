import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { ARCHIVE_MIGRATIONS } from "../archive/migrations.ts";
import {
  CLEAN_NOTE_CROPPED,
  CLEAN_NOTE_DIRECT,
  formatMoscowCleanedAt,
  photoCleanNote,
  rememberPhotoOriginal,
  saveCleanedPhoto,
  type PhotoSql,
} from "./persist.ts";

const ORIGINAL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const CLEAN =
  "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRwcICw0LDAxMDAxMDAxMDAxMDAxMDAxMDAxMDAxMDAxMDAxMDAxMDAxMDAxMDAxMDAxMDAxMDAxMDL/wAALCAABAAEDAREA/8QAHwAAABgBAQEBAQEBAQAAAAAAAAAAAAcIBgkEBQkK/wAALCAAAAIBAQEBAQEBAQAAAAAAAAAAAAcIBgkEBQkK/wgARCAABAAEDAREA/8QAFBEBAAAAAAAAAAAAAAAAAAAACf/aAAgBAQABPxA=";

async function db() {
  const pg = new PGlite();
  for (const file of ARCHIVE_MIGRATIONS) await pg.exec(file.sql);
  const sql: PhotoSql = {
    query: async <T extends Record<string, unknown> = Record<string, unknown>>(text: string, params?: unknown[]) => {
      const result = await pg.query(text, params);
      return { rows: result.rows as T[] };
    },
  };
  return { pg, sql };
}

test("processing notes distinguish a cropped banner from a direct Cloudflare pass", () => {
  assert.equal(photoCleanNote(true), CLEAN_NOTE_CROPPED);
  assert.equal(photoCleanNote(false), CLEAN_NOTE_DIRECT);
  assert.match(CLEAN_NOTE_CROPPED, /Обрезана нижняя плашка/);
  assert.match(CLEAN_NOTE_DIRECT, /Очистка и улучшение качества Cloudflare/);
});

test("moscow processing time is shown as day, short month and clock", () => {
  assert.equal(formatMoscowCleanedAt("2026-12-29T08:45:00.000Z"), "29 дек, 11:45");
  assert.equal(formatMoscowCleanedAt(null), "");
});

test("original stays untouched while clean metadata is stored", async () => {
  const { pg, sql } = await db();
  try {
    await sql.query(
      `INSERT INTO archive_items (
         id, source, source_title, url, title, lead, body, rubric, published_at,
         image_url, fingerprint, first_seen, last_seen, rewritten_body, image_clean_state
       ) VALUES (
         'p/meta', 'kraftyou', 'Крафт', 'https://t.me/p/meta', 'Двор', '', 'текст', 'news', '2026-12-29T08:00:00Z',
         $1, 'p/meta', '2026-12-29T08:00:00Z', '2026-12-29T08:00:00Z', 'готовый пересказ', 'pending'
       )`,
      [ORIGINAL],
    );
    await rememberPhotoOriginal(sql, "p/meta");
    const before = await sql.query<{ image_original: string | null; image_clean: string | null }>(
      `SELECT image_original, image_clean FROM archive_items WHERE id = 'p/meta'`,
    );
    assert.equal(before.rows[0]?.image_original, ORIGINAL);
    assert.equal(before.rows[0]?.image_clean, null);

    await saveCleanedPhoto(sql, {
      id: "p/meta",
      data: CLEAN,
      note: CLEAN_NOTE_CROPPED,
      at: "2026-12-29T08:45:00.000Z",
    });
    const stored = await sql.query<{
      image_url: string;
      image_original: string;
      image_clean: string;
      image_cleaned_at: Date | string;
      image_clean_note: string;
      image_clean_state: string;
    }>(
      `SELECT image_url, image_original, image_clean, image_cleaned_at, image_clean_note, image_clean_state
       FROM archive_items WHERE id = 'p/meta'`,
    );
    const row = stored.rows[0];
    assert.equal(row?.image_original, ORIGINAL);
    assert.equal(row?.image_url, ORIGINAL);
    assert.equal(row?.image_clean, CLEAN);
    assert.notEqual(row?.image_original, row?.image_clean);
    assert.equal(row?.image_clean_note, CLEAN_NOTE_CROPPED);
    assert.equal(row?.image_clean_state, "ok");
    const cleanedAt = row?.image_cleaned_at instanceof Date ? row.image_cleaned_at.toISOString() : String(row?.image_cleaned_at);
    assert.equal(new Date(cleanedAt).toISOString(), "2026-12-29T08:45:00.000Z");

    await rememberPhotoOriginal(sql, "p/meta");
    await saveCleanedPhoto(sql, {
      id: "p/meta",
      data: CLEAN,
      note: CLEAN_NOTE_DIRECT,
      at: "2026-12-29T09:00:00.000Z",
    });
    const again = await sql.query<{ image_original: string; image_clean_note: string }>(
      `SELECT image_original, image_clean_note FROM archive_items WHERE id = 'p/meta'`,
    );
    assert.equal(again.rows[0]?.image_original, ORIGINAL);
    assert.equal(again.rows[0]?.image_clean_note, CLEAN_NOTE_DIRECT);
  } finally {
    await pg.close();
  }
});
