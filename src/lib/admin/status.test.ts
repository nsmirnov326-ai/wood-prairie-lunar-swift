import assert from "node:assert/strict";
import test from "node:test";
import { classifyPublication, isPublicArchiveRow, photoCleanLabel } from "./status.ts";

const base = {
  source: "kraftyou",
  title: "Во дворе починили фонарь",
  body: "Во дворе на Чкалова починили фонарь у арки.",
  hiddenReason: null as string | null,
  rewrittenBody: null as string | null,
  rewriteAttempts: 0,
  hasOverride: false,
};

test("public visibility matches the site gate", () => {
  assert.equal(isPublicArchiveRow({ ...base, source: "krasno" }), true);
  assert.equal(isPublicArchiveRow({ ...base, rewrittenBody: "Пересказ редакции." }), true);
  assert.equal(isPublicArchiveRow({ ...base, hasOverride: true }), true);
  assert.equal(isPublicArchiveRow({ ...base, rewrittenBody: "Пересказ.", hiddenReason: "spam" }), false);
  assert.equal(isPublicArchiveRow({ ...base, source: "krasno", hiddenReason: "failed" }), false);
});

test("classifies published, queued and not_published without mixing them", () => {
  assert.equal(classifyPublication({ ...base, rewrittenBody: "Готовый текст." }).status, "published");
  assert.equal(classifyPublication({ ...base, source: "krasno" }).label, "На сайте");
  const queued = classifyPublication(base);
  assert.equal(queued.status, "queued");
  assert.equal(queued.reason, "Ждёт редактуры DeepSeek");
  const failed = classifyPublication({ ...base, hiddenReason: "failed", rewriteAttempts: 3 });
  assert.equal(failed.status, "not_published");
  assert.equal(failed.reason, "Ошибка редактуры DeepSeek (ответ не получен после 3 попыток)");
  const spam = classifyPublication({ ...base, hiddenReason: "spam", rewrittenBody: "Текст модели." });
  assert.equal(spam.status, "not_published");
  assert.equal(spam.reason, "Отклонено редактурой: спам");
  const manual = classifyPublication({
    ...base,
    hiddenReason: "admin",
    rewrittenBody: "Готовый текст, который редакция временно сняла.",
  });
  assert.equal(manual.status, "not_published");
  assert.equal(manual.label, "Скрыто вручную");
  assert.equal(manual.reason, "Скрыто вручную редакцией");
  assert.equal(manual.tone, "hide");
  assert.equal(isPublicArchiveRow({ ...base, rewrittenBody: "Текст.", hiddenReason: "admin" }), false);
  const bot = classifyPublication({
    ...base,
    title: "Пишите в бот",
    body: "Все вопросы задавайте в бот канала.",
  });
  assert.equal(bot.status, "not_published");
  assert.equal(bot.reason, "Скрыто фильтром слова «бот»");
  const exhausted = classifyPublication({ ...base, rewriteAttempts: 3 });
  assert.equal(exhausted.status, "not_published");
  assert.equal(exhausted.tone, "fail");
});

test("photo cleaning labels stay readable", () => {
  assert.equal(photoCleanLabel("ok", true), "Фото очищено");
  assert.equal(photoCleanLabel("pending", true), "Фото ждёт чистки");
  assert.equal(photoCleanLabel("failed", true), "Фото не очистилось");
  assert.equal(photoCleanLabel(null, false), "Без фото");
});
