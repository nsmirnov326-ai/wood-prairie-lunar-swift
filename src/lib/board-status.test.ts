import assert from "node:assert/strict";
import test from "node:test";
import { deskJunk, deskStatus } from "./board.ts";

test("desk labels stay readable and junk rows drop", () => {
  assert.equal(deskJunk(""), true);
  assert.equal(deskJunk("https://t.me/x"), true);
  assert.equal(deskJunk("Фонарь на Чкалова"), false);
  assert.equal(
    deskStatus({ hidden: "", rewritten: false, source: "kraft", imageState: null }),
    "ждёт пересказ",
  );
  assert.equal(
    deskStatus({ hidden: "admin", rewritten: true, source: "kraft", imageState: "ok" }),
    "скрыто",
  );
  assert.equal(
    deskStatus({ hidden: "failed", rewritten: false, source: "kraft", imageState: null }),
    "пересказ не вышел",
  );
  assert.equal(
    deskStatus({ hidden: "", rewritten: true, source: "kraft", imageState: "pending" }),
    "чистится фото",
  );
});
