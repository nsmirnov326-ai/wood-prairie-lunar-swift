import assert from "node:assert/strict";
import test from "node:test";
import { likelyWatermark, usableImage } from "./photos.ts";

test("stock and watermark urls are not used as photos", () => {
  assert.equal(likelyWatermark("https://cdn.shutterstock.com/a.jpg"), true);
  assert.equal(usableImage("https://cdn.example/photo.jpg"), "https://cdn.example/photo.jpg");
  assert.equal(usableImage("https://images.watermark.host/a.jpg"), null);
  assert.equal(usableImage("/api/media/abc_12"), "/api/media/abc_12");
  assert.equal(usableImage("/local.png"), null);
});
