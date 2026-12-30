import assert from "node:assert/strict";
import test from "node:test";
import { checkPhotoFile, mediaIdOf, mediaPath, sniffPhoto } from "./photo.ts";

const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const webp = Uint8Array.from([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);

test("photo upload accepts jpeg, png and webp by file bytes", () => {
  assert.equal(sniffPhoto(jpeg), "image/jpeg");
  assert.equal(sniffPhoto(png), "image/png");
  assert.equal(sniffPhoto(webp), "image/webp");
  assert.equal(checkPhotoFile({ type: "image/jpeg", bytes: jpeg }).ok, true);
  assert.equal(checkPhotoFile({ type: "image/png", bytes: png }).ok, true);
  assert.equal(checkPhotoFile({ type: "image/webp", bytes: webp }).ok, true);
});

test("photo upload rejects links, empty files, oversized files and mismatched types", () => {
  const empty = checkPhotoFile({ bytes: new Uint8Array() });
  assert.equal(empty.ok, false);
  const html = checkPhotoFile({ type: "image/jpeg", bytes: Uint8Array.from([0x3c, 0x68, 0x74, 0x6d, 0x6c]) });
  assert.equal(html.ok, false);
  const mismatch = checkPhotoFile({ type: "image/png", bytes: jpeg });
  assert.equal(mismatch.ok, true);
  if (mismatch.ok) assert.equal(mismatch.mime, "image/jpeg");
  const huge = checkPhotoFile({ type: "image/jpeg", bytes: new Uint8Array(10_000_001).fill(0xff) });
  assert.equal(huge.ok, false);
  if (!huge.ok) assert.equal(huge.error, "Файл больше 10 МБ.");
  const phone = new Uint8Array(4_000_000).fill(0xff);
  phone.set([0xff, 0xd8, 0xff]);
  assert.equal(checkPhotoFile({ type: "image/jpeg", bytes: phone }).ok, true);
  assert.equal(mediaIdOf("https://cdn.example/a.jpg"), null);
  assert.equal(mediaIdOf("/local.png"), null);
  assert.equal(mediaPath("abc_12"), "/api/media/abc_12");
  assert.equal(mediaIdOf("/api/media/abc_12"), "abc_12");
});
