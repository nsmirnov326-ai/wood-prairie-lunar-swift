import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { cropBottomBanner } from "./banner.ts";

test("cropBottomBanner trims a bottom white+red headline banner", async () => {
  const width = 400;
  const photoH = 300;
  const bannerH = 80;
  const totalH = photoH + bannerH;

  const buf = Buffer.alloc(width * totalH * 3);
  for (let y = 0; y < totalH; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 3;
      if (y < photoH) {
        buf[idx] = 60;
        buf[idx + 1] = 110;
        buf[idx + 2] = 140;
      } else if (y < photoH + 10 || y > totalH - 6 || x > width * 0.72) {
        buf[idx] = 250;
        buf[idx + 1] = 250;
        buf[idx + 2] = 250;
      } else {
        buf[idx] = 225;
        buf[idx + 1] = 20;
        buf[idx + 2] = 20;
      }
    }
  }
  const input = await sharp(buf, { raw: { width, height: totalH, channels: 3 } }).jpeg().toBuffer();
  const result = await cropBottomBanner(input);
  assert.equal(result.cropped, true);
  const out = await sharp(result.buffer).metadata();
  assert.ok((out.height ?? 0) <= photoH && (out.height ?? 0) >= photoH - 10);
});

test("cropBottomBanner leaves ordinary photos and snowy bottoms untouched", async () => {
  const width = 400;
  const height = 300;
  const buf = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 3;
      const snow = y > 220;
      buf[idx] = snow ? 245 : 70;
      buf[idx + 1] = snow ? 245 : 120;
      buf[idx + 2] = snow ? 245 : 170;
    }
  }
  const input = await sharp(buf, { raw: { width, height, channels: 3 } }).jpeg().toBuffer();
  const result = await cropBottomBanner(input);
  assert.equal(result.cropped, false);
});
