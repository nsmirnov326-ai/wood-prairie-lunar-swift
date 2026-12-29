import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { EDITORIAL_JPEG_QUALITY, editorialFinish } from "./finish.ts";

test("editorial finishing pass writes a JPEG of the same size", async () => {
  const source = await sharp({
    create: { width: 64, height: 40, channels: 3, background: { r: 90, g: 110, b: 130 } },
  })
    .jpeg({ quality: 60 })
    .toBuffer();
  const finished = await editorialFinish(source);
  assert.equal(finished[0], 0xff);
  assert.equal(finished[1], 0xd8);
  const meta = await sharp(finished).metadata();
  assert.equal(meta.format, "jpeg");
  assert.equal(meta.width, 64);
  assert.equal(meta.height, 40);
  assert.equal(EDITORIAL_JPEG_QUALITY, 88);
  assert.ok(finished.length > 32);
});
