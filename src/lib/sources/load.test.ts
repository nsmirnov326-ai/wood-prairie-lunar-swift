import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDigest } from "../city-feed.ts";
import { pipelineSources } from "../city-feed.server.ts";
import { loadSources, PAGE_CAP } from "./load.server.ts";

const here = dirname(fileURLToPath(import.meta.url));

test("сбой одного источника не роняет сводку", async () => {
  const riamoHtml = readFileSync(join(here, "fixtures/riamo-tag.html"), "utf8");
  const sources = pipelineSources().filter(
    (source) => source.source === "riamo" || source.source === "regions",
  );
  let regionsCalls = 0;
  const batches = await loadSources(sources, async (input) => {
    const url = String(input);
    assert.equal(/adm-pushkino\.ru|vk\.com|vk\.ru/i.test(url), false);
    if (url.includes("riamo.ru")) return new Response(riamoHtml, { status: 200 });
    regionsCalls += 1;
    throw new Error("regions timeout");
  });
  const digest = buildDigest(batches, Date.parse("2026-12-06T18:00:00Z"));
  assert.equal(digest.sources.find((source) => source.id === "regions")?.ok, false);
  assert.match(digest.sources.find((source) => source.id === "regions")?.note ?? "", /timeout/);
  assert.equal(digest.sources.find((source) => source.id === "riamo")?.ok, true);
  assert.ok(digest.items.some((item) => item.url.includes("riamo.ru")));
  assert.equal(regionsCalls, 1);
  assert.ok(PAGE_CAP <= 2);
});

test("телеграм не листает больше двух страниц", async () => {
  const calls: string[] = [];
  const html =
    '<div class="tgme_widget_message_wrap"><div data-post="tvsmoru/10"><time datetime="2026-12-06T10:00:00Z"></time><div class="tgme_widget_message_text">Уважаемые жители Красноармейска! Завтра с 9:00 до 17:00 не будет воды на проспекте Испытателей, запаситесь с вечера.</div></div></div>';
  const [batch] = await loadSources(
    [
      {
        source: "tvsmoru",
        title: "ТеплоВодоСнабжение",
        scope: "region",
        pages: 9,
        type: "telegram",
        adapter: "telegram",
      },
    ],
    async (input) => {
      calls.push(String(input));
      return new Response(html, { status: 200 });
    },
  );
  assert.ok(batch);
  assert.equal(batch.error, undefined);
  assert.equal(calls.length, PAGE_CAP);
  const digest = buildDigest([batch], Date.parse("2026-12-06T12:00:00Z"));
  assert.equal(digest.sources[0]?.ok, true);
  assert.equal(digest.outages[0]?.type, "water");
  assert.equal(digest.outages[0]?.source, "tvsmoru");
});
