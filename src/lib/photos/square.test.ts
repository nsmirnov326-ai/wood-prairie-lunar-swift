import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { cropSquare, padToSquare } from "./square.ts";

test("a wide photo is padded to a square and cropped back to its size", async () => {
  const source = await sharp({
    create: { width: 40, height: 20, channels: 3, background: { r: 200, g: 20, b: 20 } },
  })
    .jpeg()
    .toBuffer();
  const pad = await padToSquare(source);
  const padded = await sharp(pad.jpeg).metadata();
  assert.equal(padded.width, padded.height);
  assert.ok((padded.width ?? 0) <= 511);
  const fake = await sharp(pad.jpeg).resize(1024, 1024).jpeg().toBuffer();
  const back = await cropSquare(fake, pad);
  const meta = await sharp(back).metadata();
  assert.equal(meta.width, 40);
  assert.equal(meta.height, 20);
});
