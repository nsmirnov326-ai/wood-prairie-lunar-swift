import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { archiveSlug, extractSlugHash, md5Hex8, slugifyTitle } from "./slug.ts";

test("md5Hex8 matches Node crypto md5 (same as PostgreSQL md5)", () => {
  for (const sample of [
    "kraftyou/54508",
    "krasno_online/1234",
    "vk:wall-123456_789",
    "manual-1767110000000",
    "кириллица/тест",
  ]) {
    const expected = createHash("md5").update(sample, "utf8").digest("hex").slice(0, 8);
    assert.equal(md5Hex8(sample), expected, `mismatch for ${sample}`);
  }
});

test("archiveSlug builds transliterated readable slug without source channel name", () => {
  const slug = archiveSlug("kraftyou/54508", "В лесопарке 2 и 7 января пройдут новогодние программы");
  assert.ok(slug.startsWith("v-lesoparke-2-i-7-yanvarya-"), slug);
  assert.ok(!slug.includes("kraftyou"), slug);
  assert.ok(!slug.includes("%"), slug);
  assert.equal(extractSlugHash(slug), md5Hex8("kraftyou/54508"));
});

test("slugifyTitle falls back cleanly on empty or punctuation-only titles", () => {
  assert.equal(slugifyTitle(""), "novost");
  assert.equal(slugifyTitle("!!! — ..."), "novost");
});

test("extractSlugHash ignores raw legacy ids with slashes or colons", () => {
  assert.equal(extractSlugHash("kraftyou/54508"), null);
  assert.equal(extractSlugHash("vk:wall-123_456"), null);
});
