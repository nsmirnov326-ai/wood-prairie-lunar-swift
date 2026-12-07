import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { extractAfisha } from "../extract/events.ts";
import { extractOutages } from "../extract/outages.ts";
import { DEDUP } from "./config.ts";
import { buildFeatures, fuzzyScore } from "./compare.ts";
import { dedupePrepared, canonicalUrl, normalizeText, textKey } from "./index.ts";
import { createJsonSeenStore, createMemorySeenStore } from "./store.ts";
import { idfOf } from "./text.ts";
import type { DedupPost, ForwardedFrom } from "./types.ts";

function post(fields: {
  id: string;
  at: string;
  text: string;
  url: string;
  source: string;
  sourceTitle: string;
  image?: string | null;
  forwardedFrom?: ForwardedFrom | null;
  kind?: string;
}): DedupPost {
  const afisha = extractAfisha(fields.text, fields.at);
  const outages = extractOutages(fields.text, fields.at);
  const kind =
    fields.kind ??
    (afisha.length
      ? "afisha"
      : outages[0]?.type === "power"
        ? "power"
        : outages.length
          ? "water"
          : "news");
  const title = fields.text.replace(/\s+/g, " ").trim().slice(0, 140);
  return {
    ...fields,
    image: fields.image ?? null,
    forwardedFrom: fields.forwardedFrom ?? null,
    kind,
    title,
    lead: title,
    fingerprint: title,
    outages,
    afisha,
  };
}

const GDK = `Приглашаем на спектакль «Щелкунчик»!
12 декабря в 18:00
Городской дворец культуры Красноармейска, ул. Академика Янгеля, 33
Возраст 6+
Билеты в кассе с 10 декабря.`;

const KRASNO = `В Красноармейске во Дворце культуры Красноармейска покажут спектакль «Щелкунчик». Приглашаем всех 12 декабря, начало в 18:00. Билеты 500 руб., возраст 6+.`;

test("один и тот же спектакль ГДК и Krasno Online склеивается, канон — площадка", () => {
  const venue = post({
    id: "krasnogdk/501",
    at: "2026-12-05T09:00:00Z",
    text: GDK,
    url: "https://t.me/krasnogdk/501",
    source: "krasnogdk",
    sourceTitle: "ГДК Красноармейск",
  });
  const paper = post({
    id: "krasno_online/88",
    at: "2026-12-05T11:00:00Z",
    text: KRASNO,
    url: "https://t.me/krasno_online/88",
    source: "krasno_online",
    sourceTitle: "Krasno Online",
    image: "https://cdn.example/nutcracker.jpg",
  });
  assert.ok(venue.afisha.length, "ГДК не разобран как афиша");
  assert.ok(paper.afisha.length, "Krasno Online не разобран как афиша");
  assert.equal(venue.afisha[0]?.date, paper.afisha[0]?.date);
  const { items, stats } = dedupePrepared([paper, venue], {
    now: Date.parse("2026-12-05T12:00:00Z"),
  });
  assert.equal(items.length, 1);
  assert.equal(items[0]?.source, "krasnogdk");
  assert.equal(items[0]?.dedup.stage, "fact");
  assert.equal(items[0]?.dedup.borderline, false);
  assert.equal(items[0]?.alsoReported.length, 1);
  assert.equal(items[0]?.alsoReported[0]?.source, "Krasno Online");
  assert.equal(items[0]?.alsoReported[0]?.url, "https://t.me/krasno_online/88");
  assert.equal(items[0]?.image, "https://cdn.example/nutcracker.jpg");
  assert.equal(items[0]?.afisha[0]?.price, "500 руб.");
  assert.equal(stats.clusters, 1);
  assert.equal(stats.afishaAfter, 1);
});

test("другой день того же спектакля остаётся отдельным событием", () => {
  const friday = post({
    id: "krasnogdk/501",
    at: "2026-12-05T09:00:00Z",
    text: GDK,
    url: "https://t.me/krasnogdk/501",
    source: "krasnogdk",
    sourceTitle: "ГДК Красноармейск",
  });
  const saturday = post({
    id: "krasnogdk/502",
    at: "2026-12-05T09:10:00Z",
    text: GDK.replace("12 декабря", "13 декабря"),
    url: "https://t.me/krasnogdk/502",
    source: "krasnogdk",
    sourceTitle: "ГДК Красноармейск",
  });
  const { items } = dedupePrepared([friday, saturday], { now: Date.parse("2026-12-05T12:00:00Z") });
  assert.equal(items.length, 2);
  assert.notEqual(items[0]?.dedup.clusterId, items[1]?.dedup.clusterId);
  const dates = items.flatMap((item) => item.afisha.map((event) => event.date)).sort();
  assert.deepEqual(dates, ["2026-12-12", "2026-12-13"]);
});

test("репост с тем же текстом и меткой пересылки склеивается точным этапом", () => {
  const original = `Уважаемые жители Красноармейска! В субботу приглашаем на ёлку во Дворец культуры Красноармейска. Начало в 16:00, вход свободный, адрес: улица Академика Янгеля, 33.`;
  const venue = post({
    id: "krasnogdk/77",
    at: "2026-12-04T08:00:00Z",
    text: original,
    url: "https://t.me/krasnogdk/77",
    source: "krasnogdk",
    sourceTitle: "ГДК Красноармейск",
  });
  const repost = post({
    id: "kraftyou/900",
    at: "2026-12-04T09:00:00Z",
    text: `Переслано из ГДК Красноармейск\n${original} 🎄 #афиша https://t.me/krasnogdk/77`,
    url: "https://t.me/s/kraftyou/900?utm_source=vk&fbclid=abc",
    source: "kraftyou",
    sourceTitle: "Красноармейский Крафт",
    forwardedFrom: { name: "ГДК Красноармейск", url: "https://telegram.me/krasnogdk/77" },
  });
  const { items } = dedupePrepared([repost, venue], { now: Date.parse("2026-12-04T12:00:00Z") });
  assert.equal(items.length, 1);
  assert.equal(items[0]?.source, "krasnogdk");
  assert.equal(items[0]?.dedup.stage, "exact");
  assert.equal(items[0]?.alsoReported[0]?.source, "Красноармейский Крафт");
});

test("канонический адрес снимает метки и приводит ссылки Telegram к одному виду", () => {
  assert.equal(
    canonicalUrl("https://t.me/s/krasnogdk/77?utm_source=vk&fbclid=abc"),
    "https://t.me/krasnogdk/77",
  );
  assert.equal(canonicalUrl("https://telegram.me/krasnogdk/77"), "https://t.me/krasnogdk/77");
  assert.equal(
    canonicalUrl("https://www.riamo.ru/news/gorod/elka/?utm_medium=cpc&yclid=1"),
    "https://riamo.ru/news/gorod/elka",
  );
  const plain = "Воды не будет на проспекте Испытателей завтра с девяти до пяти";
  const noisy = `🎄 ${plain}!!! #жкх https://t.me/tvsmoru/1`;
  assert.equal(textKey(plain), textKey(noisy));
  assert.equal(normalizeText(plain), normalizeText(`  ${plain.toUpperCase()}  `));
});

test("два отключения в один день на разных улицах не склеиваются, одно и то же — склеивается", () => {
  const utility = post({
    id: "tvsmoru/10",
    at: "2026-12-09T07:00:00Z",
    text: "Уважаемые жители Красноармейска! 10.12.2026 с 09:00 до 17:00 приостановлена подача холодной воды по проспекту Испытателей, д. 10, 12. Просьба сделать запас.",
    url: "https://t.me/tvsmoru/10",
    source: "tvsmoru",
    sourceTitle: "ТеплоВодоСнабжение",
  });
  const admin = post({
    id: "Push_kaa/10",
    at: "2026-12-09T08:00:00Z",
    text: "10 декабря с 9:00 до 17:00 не будет воды на проспекте Испытателей, д. 10, 12. Просьба к жителям Красноармейска сделать запас воды заранее.",
    url: "https://t.me/Push_kaa/10",
    source: "Push_kaa",
    sourceTitle: "Администрация округа",
  });
  const otherStreet = post({
    id: "Push_kaa/11",
    at: "2026-12-09T08:05:00Z",
    text: "10 декабря с 9:00 до 17:00 не будет воды на улице Чкалова, д. 4. Отдельная авария на трубопроводе, запас воды лучше сделать с вечера.",
    url: "https://t.me/Push_kaa/11",
    source: "Push_kaa",
    sourceTitle: "Администрация округа",
  });
  const power = post({
    id: "tvsmoru/12",
    at: "2026-12-09T08:10:00Z",
    text: "10 декабря с 9:00 до 17:00 не будет света на проспекте Испытателей, д. 10, 12. Отключение электроэнергии, не воды.",
    url: "https://t.me/tvsmoru/12",
    source: "tvsmoru",
    sourceTitle: "ТеплоВодоСнабжение",
  });
  assert.equal(utility.outages[0]?.type, "water");
  assert.ok(utility.outages[0]?.places.length, "нет адреса у ресурсоснабжающей");
  assert.equal(otherStreet.outages[0]?.type, "water");
  assert.equal(power.outages[0]?.type, "power");
  const { items } = dedupePrepared([admin, utility, otherStreet, power], {
    now: Date.parse("2026-12-09T12:00:00Z"),
  });
  const aboutWaterMain = items.filter((item) =>
    item.outages.some(
      (outage) => outage.type === "water" && /Испытателей/i.test(outage.places.join(" ")),
    ),
  );
  assert.equal(aboutWaterMain.length, 1);
  assert.equal(aboutWaterMain[0]?.source, "tvsmoru");
  assert.ok(
    aboutWaterMain[0]?.alsoReported.some((entry) => entry.source === "Администрация округа"),
  );
  assert.ok(
    items.some((item) => item.outages.some((outage) => /Чкалова/i.test(outage.places.join(" ")))),
  );
  assert.ok(items.some((item) => item.outages.some((outage) => outage.type === "power")));
  assert.equal(items.length, 3);
});

test("разные новости, где общее только слово Красноармейск, не склеиваются", () => {
  const rink = post({
    id: "kraftyou/1",
    at: "2026-12-06T10:00:00Z",
    text: "В Красноармейске у Московских ворот открыли каток. Вечером жители вышли на лёд, играют дети и родители.",
    url: "https://t.me/kraftyou/1",
    source: "kraftyou",
    sourceTitle: "Красноармейский Крафт",
    kind: "news",
  });
  const lights = post({
    id: "krasno_online/2",
    at: "2026-12-06T15:00:00Z",
    text: "В Красноармейске на проспекте Ленина отремонтировали освещение у остановок. Фонари снова горят после замены ламп.",
    url: "https://t.me/krasno_online/2",
    source: "krasno_online",
    sourceTitle: "Krasno Online",
    kind: "news",
  });
  const { items } = dedupePrepared([rink, lights], { now: Date.parse("2026-12-06T18:00:00Z") });
  assert.equal(items.length, 2);
  assert.equal(items[0]?.alsoReported.length, 0);
  assert.equal(items[1]?.alsoReported.length, 0);
  assert.equal(items[0]?.dedup.borderline, false);
  assert.equal(items[1]?.dedup.borderline, false);
});

test("пересказ одной и той же новости попадает в один нечёткий кластер", () => {
  const local = post({
    id: "kraftyou/30",
    at: "2026-12-06T08:00:00Z",
    text: "Коммунальные службы вывезли снег с проспекта Испытателей после ночного снегопада. Техника работала с раннего утра, проезд снова открыт для машин.",
    url: "https://t.me/kraftyou/30",
    source: "kraftyou",
    sourceTitle: "Красноармейский Крафт",
    kind: "news",
  });
  const paper = post({
    id: "krasno_online/31",
    at: "2026-12-06T11:00:00Z",
    text: "После ночного снегопада с проспекта Испытателей вывезли снег: коммунальная техника работала всё утро, проезд открыт для машин.",
    url: "https://t.me/krasno_online/31",
    source: "krasno_online",
    sourceTitle: "Krasno Online",
    kind: "news",
  });
  const { items } = dedupePrepared([paper, local], { now: Date.parse("2026-12-06T18:00:00Z") });
  assert.equal(items.length, 1, items.map((item) => item.dedup.score).join(","));
  assert.equal(items[0]?.source, "kraftyou");
  assert.equal(items[0]?.dedup.stage, "fuzzy");
  assert.equal(items[0]?.dedup.borderline, false);
  assert.equal(items[0]?.alsoReported[0]?.source, "Krasno Online");
});

test("цепочка похожих заметок не склеивает несвязанные концы", () => {
  const ice = post({
    id: "kraftyou/a",
    at: "2026-12-06T08:00:00Z",
    text: "На проспекте Испытателей после снегопада образовалась наледь, коммунальщики посыпают проезжую часть песком и солью.",
    url: "https://t.me/kraftyou/a",
    source: "kraftyou",
    sourceTitle: "Красноармейский Крафт",
    kind: "news",
  });
  const both = post({
    id: "kraftyou/b",
    at: "2026-12-06T09:00:00Z",
    text: "На проспекте Испытателей после снегопада образовалась наледь, коммунальщики посыпают проезжую часть. В школе номер 1 на улице Академика Янгеля прошёл отдельный урок безопасности для младших классов.",
    url: "https://t.me/kraftyou/b",
    source: "kraftyou",
    sourceTitle: "Красноармейский Крафт",
    kind: "news",
  });
  const school = post({
    id: "kraftyou/c",
    at: "2026-12-06T10:00:00Z",
    text: "В школе номер 1 на улице Академика Янгеля прошёл урок безопасности для младших классов: дети разбирали маршрут от дома до школы.",
    url: "https://t.me/kraftyou/c",
    source: "kraftyou",
    sourceTitle: "Красноармейский Крафт",
    kind: "news",
  });
  const { items } = dedupePrepared([ice, both, school], {
    now: Date.parse("2026-12-06T12:00:00Z"),
  });
  const iceItem = items.find(
    (item) =>
      item.url.endsWith("/a") || item.alsoReported.some((entry) => entry.url.endsWith("/a")),
  );
  const schoolItem = items.find(
    (item) =>
      item.url.endsWith("/c") || item.alsoReported.some((entry) => entry.url.endsWith("/c")),
  );
  assert.ok(iceItem && schoolItem);
  assert.notEqual(iceItem?.dedup.clusterId, schoolItem?.dedup.clusterId);
});

test("пограничный пересказ помечается, но модель не вызывается", () => {
  const left = post({
    id: "kraftyou/p",
    at: "2026-12-06T08:00:00Z",
    text: "У Московских ворот продолжается ремонт пешеходной дорожки. Глава округа посмотрел площадку и обсудил сроки ремонта с рабочими у ворот.",
    url: "https://t.me/kraftyou/p",
    source: "kraftyou",
    sourceTitle: "Красноармейский Крафт",
    kind: "news",
  });
  const right = post({
    id: "riamo/p",
    at: "2026-12-06T16:00:00Z",
    text: "Глава округа приехал к Московским воротам на ремонт пешеходной дорожки. На площадке обсудили сроки, плитку и фонари рядом с воротами.",
    url: "https://riamo.ru/news/dorozhka/",
    source: "riamo",
    sourceTitle: "РИАМО",
    kind: "news",
  });
  const features = [left, right].map(buildFeatures);
  const score = fuzzyScore(features[0]!, features[1]!, idfOf(features.map((item) => item.tokens)));
  const { items } = dedupePrepared([left, right], { now: Date.parse("2026-12-06T18:00:00Z") });
  if (score >= DEDUP.fuzzyLow && score < DEDUP.fuzzyHigh) {
    assert.equal(items.length, 1);
    assert.equal(items[0]?.dedup.borderline, true);
    assert.equal(items[0]?.dedup.stage, "fuzzy");
    assert.equal(items[0]?.members?.length, 2);
    assert.ok(items[0]?.members?.some((member) => member.url.endsWith("/p")));
    assert.ok(items[0]?.members?.some((member) => member.url.includes("riamo.ru")));
  } else {
    assert.fail(`ожидался пограничный балл, получилось ${score}`);
  }
});

test("пост, увиденный вчера, узнаётся в сегодняшнем репосте", () => {
  const now = Date.parse("2026-12-07T08:00:00Z");
  const store = createMemorySeenStore();
  const admin = post({
    id: "Push_kaa/40",
    at: "2026-12-06T08:00:00Z",
    text: "Администрация округа сообщает: в Красноармейске у Московских ворот 8 декабря откроется каток. Вход свободный, каток работает до 21:00.",
    url: "https://t.me/Push_kaa/40",
    source: "Push_kaa",
    sourceTitle: "Администрация округа",
    kind: "news",
  });
  const first = dedupePrepared([admin], { now, seen: store });
  const repost = post({
    id: "krasno_online/41",
    at: "2026-12-07T07:00:00Z",
    text: "Администрация округа сообщает: в Красноармейске у Московских ворот 8 декабря откроется каток. Вход свободный, каток работает до 21:00.",
    url: "https://t.me/krasno_online/41",
    source: "krasno_online",
    sourceTitle: "Krasno Online",
    kind: "news",
  });
  const again = dedupePrepared([repost], { now: now + 23 * 60 * 60 * 1000, seen: store });
  assert.equal(again.items.length, 1);
  assert.equal(again.items[0]?.source, "krasno_online");
  assert.equal(again.items[0]?.alsoReported[0]?.source, "Администрация округа");
  assert.equal(again.items[0]?.dedup.stage, "exact");
  assert.equal(again.items[0]?.dedup.clusterId, first.items[0]?.dedup.clusterId);
});

test("хранилище на диске помнит запись и забывает её после срока", () => {
  const dir = mkdtempSync(join(tmpdir(), "dedup-seen-"));
  try {
    const store = createJsonSeenStore(join(dir, "seen.json"));
    const now = Date.parse("2026-12-07T08:00:00Z");
    const item = post({
      id: "kraftyou/7",
      at: "2026-12-07T07:00:00Z",
      text: "В Красноармейске на улице Чкалова поставили новую остановку. Автобусы начнут заезжать туда со следующей недели, расписание пока прежнее.",
      url: "https://t.me/kraftyou/7",
      source: "kraftyou",
      sourceTitle: "Красноармейский Крафт",
      kind: "news",
    });
    dedupePrepared([item], { now, seen: store });
    const saved = JSON.parse(readFileSync(join(dir, "seen.json"), "utf8")) as {
      records: { url: string }[];
    };
    assert.equal(saved.records.length, 1);
    assert.equal(saved.records[0]?.url, "https://t.me/kraftyou/7");
    const later = createJsonSeenStore(join(dir, "seen.json"));
    const stale = dedupePrepared([], { now: now + DEDUP.seenTtlMs + 60_000, seen: later });
    assert.equal(stale.stats.before, 0);
    const raw = JSON.parse(readFileSync(join(dir, "seen.json"), "utf8")) as { records: unknown[] };
    assert.equal(raw.records.length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
