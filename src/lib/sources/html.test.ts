import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseRegionsPage, parseRiamoPage } from "./html.ts";

const here = dirname(fileURLToPath(import.meta.url));

test("РИАМО: разбор сохранённой страницы тега без сети", () => {
  const html = readFileSync(join(here, "fixtures/riamo-tag.html"), "utf8");
  const posts = parseRiamoPage(html);
  assert.ok(posts.length >= 8, `мало карточек: ${posts.length}`);
  assert.ok(posts.every((post) => post.url.startsWith("https://riamo.ru/news/")));
  assert.ok(posts.every((post) => post.text.length > 20 && !Number.isNaN(Date.parse(post.at))));
  const house = posts.find((post) => post.url.includes("ulitse-lermontova"));
  assert.ok(house);
  assert.match(house.text, /Лермонтова/);
  assert.equal(new Set(posts.map((post) => post.url)).size, posts.length);
});

test("regions.ru: разбор сохранённой ленты, с лидом из той же страницы", () => {
  const html = readFileSync(join(here, "fixtures/regions-pushkino.html"), "utf8");
  const posts = parseRegionsPage(html);
  assert.ok(posts.length >= 10, `мало карточек: ${posts.length}`);
  assert.ok(posts.every((post) => post.url.startsWith("https://regions.ru/pushkino/")));
  assert.equal(new Set(posts.map((post) => post.url)).size, posts.length);
  const chemistry = posts.find((post) => post.url.includes("proizvoditel-bytovoj-himii"));
  assert.ok(chemistry);
  assert.match(chemistry.text, /Красноармейска/);
  assert.match(chemistry.text, /Кульков|бытовую химию/);
  const ice = posts.find((post) => post.text.includes("тонкий лед"));
  assert.ok(ice);
  assert.doesNotMatch(ice.text, /Кульков|бытовую химию/);
  assert.ok(
    posts.some((post) => /krasnoarmejsk|bann/i.test(post.url)),
    "на странице должна быть заметка про Красноармейск",
  );
  const stamps = posts.map((post) => Date.parse(post.at));
  assert.ok(stamps.every((stamp) => !Number.isNaN(stamp)));
  const sorted = [...stamps].sort((a, b) => b - a);
  assert.deepEqual(stamps, sorted);
});
