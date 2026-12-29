import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { BUILD_STUB } from "../env.server.ts";
import { buildDigest, type CityDigest } from "../city-feed.ts";
import { ARCHIVE_MIGRATIONS, archiveMigrationFiles } from "./migrations.ts";
import { hasMark, markLoose, parseArchiveQuery, searchPlan, splitMarks } from "./query.ts";
import { archiveConfigured, listArchive, persistCityDigest, searchArchive, sharedStore } from "./store.ts";

const exec = promisify(execFile);
const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");

test("a build stub is not a database", () => {
  assert.equal(archiveConfigured({ DATABASE_URL: `  ${BUILD_STUB}  ` }), false);
  assert.equal(archiveConfigured({}), false);
  assert.equal(archiveConfigured({ DATABASE_URL: "   " }), false);
  assert.equal(archiveConfigured({ DATABASE_URL: "postgres://localhost/krasno" }), true);
});

test("without a database the archive stays quiet and does not connect", async () => {
  const previous = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    assert.equal(sharedStore(), null);
    assert.equal(await persistCityDigest({} as CityDigest), 0);
    const list = await listArchive({ page: 1 });
    assert.equal(list.enabled, false);
    assert.equal(list.unavailable, false);
    assert.deepEqual(list.items, []);
    const found = await searchArchive({ q: "отключение" });
    assert.equal(found.enabled, false);
    assert.deepEqual(found.items, []);
    const digest = buildDigest([], Date.parse("2026-12-08T12:00:00Z"));
    assert.equal(digest.items.length, 0);
    assert.equal(await persistCityDigest(digest), 0);
  } finally {
    if (previous === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous;
  }
});

test("embedded archive sql is the review file and an empty list fails out loud", () => {
  const review = readFileSync(join(root, "migrations/archive/0001_archive.sql"), "utf8");
  const reviewBody = readFileSync(join(root, "migrations/archive/0002_rewritten_body.sql"), "utf8");
  assert.equal(ARCHIVE_MIGRATIONS[0]?.name, "0001_archive.sql");
  assert.equal(ARCHIVE_MIGRATIONS[0]?.sql.trim(), review.trim());
  assert.equal(ARCHIVE_MIGRATIONS[1]?.name, "0002_rewritten_body.sql");
  assert.equal(ARCHIVE_MIGRATIONS[1]?.sql.trim(), reviewBody.trim());
  assert.match(ARCHIVE_MIGRATIONS[0]?.sql ?? "", /CREATE TABLE IF NOT EXISTS archive_items/);
  assert.match(ARCHIVE_MIGRATIONS[1]?.sql ?? "", /rewritten_body/);
  const reviewAdmin = readFileSync(join(root, "migrations/archive/0003_admin.sql"), "utf8");
  const reviewEdits = readFileSync(join(root, "migrations/archive/0004_admin_edits.sql"), "utf8");
  assert.equal(ARCHIVE_MIGRATIONS[2]?.name, "0003_admin.sql");
  assert.equal(ARCHIVE_MIGRATIONS[2]?.sql.trim(), reviewAdmin.trim());
  assert.equal(ARCHIVE_MIGRATIONS[3]?.name, "0004_admin_edits.sql");
  assert.equal(ARCHIVE_MIGRATIONS[3]?.sql.trim(), reviewEdits.trim());
  const reviewGate = readFileSync(join(root, "migrations/archive/0005_feed_gate.sql"), "utf8");
  assert.equal(ARCHIVE_MIGRATIONS[4]?.name, "0005_feed_gate.sql");
  assert.equal(ARCHIVE_MIGRATIONS[4]?.sql.trim(), reviewGate.trim());
  const reviewBoard = readFileSync(join(root, "migrations/archive/0006_board.sql"), "utf8");
  assert.equal(ARCHIVE_MIGRATIONS[5]?.name, "0006_board.sql");
  assert.equal(ARCHIVE_MIGRATIONS[5]?.sql.trim(), reviewBoard.trim());
  const reviewPhoto = readFileSync(join(root, "migrations/archive/0007_photo_clean.sql"), "utf8");
  assert.equal(ARCHIVE_MIGRATIONS[6]?.name, "0007_photo_clean.sql");
  assert.equal(ARCHIVE_MIGRATIONS[6]?.sql.trim(), reviewPhoto.trim());
  const reviewBus = readFileSync(join(root, "migrations/archive/0008_bus_routes.sql"), "utf8");
  assert.equal(ARCHIVE_MIGRATIONS[7]?.name, "0008_bus_routes.sql");
  assert.equal(ARCHIVE_MIGRATIONS[7]?.sql.trim(), reviewBus.trim());
  const reviewMedia = readFileSync(join(root, "migrations/archive/0009_admin_media.sql"), "utf8");
  assert.equal(ARCHIVE_MIGRATIONS[8]?.name, "0009_admin_media.sql");
  assert.equal(ARCHIVE_MIGRATIONS[8]?.sql.trim(), reviewMedia.trim());
  const reviewDesk = readFileSync(join(root, "migrations/archive/0010_admin_desk_fields.sql"), "utf8");
  assert.equal(ARCHIVE_MIGRATIONS[9]?.name, "0010_admin_desk_fields.sql");
  assert.equal(ARCHIVE_MIGRATIONS[9]?.sql.trim(), reviewDesk.trim());
  const reviewClassifieds = readFileSync(join(root, "migrations/archive/0011_classifieds_moderation.sql"), "utf8");
  assert.equal(ARCHIVE_MIGRATIONS[10]?.name, "0011_classifieds_moderation.sql");
  assert.equal(ARCHIVE_MIGRATIONS[10]?.sql.trim(), reviewClassifieds.trim());
  assert.match(ARCHIVE_MIGRATIONS[10]?.sql ?? "", /ADD COLUMN IF NOT EXISTS hidden/);
  assert.doesNotMatch(ARCHIVE_MIGRATIONS[10]?.sql ?? "", /DROP TABLE|DROP COLUMN|DELETE FROM|TRUNCATE/i);
  const reviewAds = readFileSync(join(root, "migrations/archive/0012_admin_ads.sql"), "utf8");
  assert.equal(ARCHIVE_MIGRATIONS[11]?.name, "0012_admin_ads.sql");
  assert.equal(ARCHIVE_MIGRATIONS[11]?.sql.trim(), reviewAds.trim());
  assert.match(ARCHIVE_MIGRATIONS[11]?.sql ?? "", /ADD COLUMN IF NOT EXISTS headline/);
  assert.match(ARCHIVE_MIGRATIONS[11]?.sql ?? "", /ADD COLUMN IF NOT EXISTS mark/);
  assert.doesNotMatch(ARCHIVE_MIGRATIONS[11]?.sql ?? "", /DROP TABLE|DROP COLUMN|DELETE FROM|TRUNCATE/i);
  const reviewLedger = readFileSync(join(root, "migrations/archive/0013_photo_ledger.sql"), "utf8");
  assert.equal(ARCHIVE_MIGRATIONS[12]?.name, "0013_photo_ledger.sql");
  assert.equal(ARCHIVE_MIGRATIONS[12]?.sql.trim(), reviewLedger.trim());
  assert.match(ARCHIVE_MIGRATIONS[12]?.sql ?? "", /ADD COLUMN IF NOT EXISTS image_clean_error/);
  assert.doesNotMatch(ARCHIVE_MIGRATIONS[12]?.sql ?? "", /DROP TABLE|DROP COLUMN|DELETE FROM|TRUNCATE/i);
  const reviewCity = readFileSync(join(root, "migrations/archive/0014_city_status.sql"), "utf8");
  assert.equal(ARCHIVE_MIGRATIONS[13]?.name, "0014_city_status.sql");
  assert.equal(ARCHIVE_MIGRATIONS[13]?.sql.trim(), reviewCity.trim());
  assert.match(ARCHIVE_MIGRATIONS[13]?.sql ?? "", /CREATE TABLE IF NOT EXISTS city_status/);
  assert.doesNotMatch(ARCHIVE_MIGRATIONS[13]?.sql ?? "", /DROP TABLE|DROP COLUMN|DELETE FROM|TRUNCATE/i);
  const reviewMeta = readFileSync(join(root, "migrations/archive/0015_photo_clean_meta.sql"), "utf8");
  assert.equal(ARCHIVE_MIGRATIONS[14]?.name, "0015_photo_clean_meta.sql");
  assert.equal(ARCHIVE_MIGRATIONS[14]?.sql.trim(), reviewMeta.trim());
  assert.match(ARCHIVE_MIGRATIONS[14]?.sql ?? "", /ADD COLUMN IF NOT EXISTS image_cleaned_at/);
  assert.match(ARCHIVE_MIGRATIONS[14]?.sql ?? "", /ADD COLUMN IF NOT EXISTS image_clean_note/);
  assert.doesNotMatch(ARCHIVE_MIGRATIONS[14]?.sql ?? "", /DROP TABLE|DROP COLUMN|DELETE FROM|TRUNCATE/i);
  const errors: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => {
    errors.push(args.map(String).join(" "));
  };
  try {
    assert.throws(() => archiveMigrationFiles([]), /archive_items не создана/);
    assert.match(errors.join("\n"), /миграции не найдены/);
  } finally {
    console.error = original;
  }
});

test("build-time migrate does nothing without DATABASE_URL", async () => {
  const env = { ...process.env };
  delete env.DATABASE_URL;
  const missing = await exec(process.execPath, ["scripts/migrate.mjs"], { cwd: root, env });
  assert.match(missing.stdout, /DATABASE_URL not set/);
  env.DATABASE_URL = BUILD_STUB;
  const stub = await exec(process.execPath, ["scripts/migrate.mjs"], { cwd: root, env });
  assert.match(stub.stdout, /DATABASE_URL not set/);
});

test("street queries keep a prefix and do not match unrelated words", () => {
  const short = searchPlan("Чкал");
  assert.equal(short.prefix, "чкал:*");
  assert.deepEqual(short.likes, ["%чкал%"]);
  assert.deepEqual(short.stems, ["чкал"]);
  const full = searchPlan("Чкалова");
  assert.equal(full.prefix, "чкалова:*");
  assert.deepEqual(full.likes, []);
  assert.deepEqual(full.stems, ["чкал"]);
});

test("search marks and archive filters stay strict", () => {
  assert.equal(parseArchiveQuery({ page: "3", rubric: "zhkh", month: "2026-12" }).page, 3);
  assert.equal(parseArchiveQuery({ rubric: "vk", month: "декабря" }).rubric, "");
  assert.equal(parseArchiveQuery({ month: "2026-12" }).month, "2026-12");
  const parts = splitMarks("до \u0001отключения\u0002 воды");
  assert.equal(hasMark(parts), true);
  assert.equal(parts.find((part) => part.mark)?.text, "отключения");
  const loose = markLoose("на улице Чкалова", "Чкалов");
  assert.equal(loose.find((part) => part.mark)?.text, "Чкалов");
});
