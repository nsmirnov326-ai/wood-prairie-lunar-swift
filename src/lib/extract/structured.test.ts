import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { extractAfisha } from "./events.ts";
import { extractOutages, type Outage } from "./outages.ts";

type Row = { source: string; url: string; date: string; text: string };

const rows = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), "fixtures/posts.json"), "utf8"),
) as Row[];

const byUrl = new Map(rows.map((row) => [row.url, row]));

function row(url: string): Row {
  const found = byUrl.get(url);
  assert.ok(found, url);
  return found;
}

function outages(url: string): Outage[] {
  const post = row(url);
  return extractOutages(post.text, post.date);
}

function ofType(url: string, type: Outage["type"]): Outage {
  const found = outages(url).find((item) => item.type === type);
  assert.ok(
    found,
    `${url} → ${type}, got ${
      outages(url)
        .map((item) => item.type)
        .join(",") || "ничего"
    }`,
  );
  return found;
}

function places(item: Outage): string {
  return item.places.join(" | ");
}

test("реальные тексты: ГВС в Северном, 21 августа с 9 часов", () => {
  const item = ofType("https://t.me/tvsmoru/3658", "water");
  assert.deepEqual(item.dates, ["2026-08-21"]);
  assert.equal(item.timeFrom, "09:00");
  assert.equal(item.timeTo, null);
  assert.match(places(item), /Северн/);
  assert.match(places(item), /д\. 1/);
});

test("реальные тексты: ЦО и ГВС на Краснофлотской, 6 марта 12:00–18:00", () => {
  const list = outages("https://t.me/tvsmoru/3622");
  const heat = list.find((item) => item.type === "heat");
  const water = list.find((item) => item.type === "water");
  assert.ok(heat && water);
  assert.deepEqual(heat.dates, ["2026-03-06"]);
  assert.equal(heat.timeFrom, "12:00");
  assert.equal(heat.timeTo, "18:00");
  assert.match(places(heat), /Краснофлотск/);
  assert.match(places(heat), /7А/);
  assert.equal(water.timeFrom, "12:00");
});

test("реальные тексты: тепло на Северном и Испытателей, 4 марта с 10:00", () => {
  const item = ofType("https://t.me/tvsmoru/3614", "heat");
  assert.deepEqual(item.dates, ["2026-03-04"]);
  assert.equal(item.timeFrom, "10:00");
  assert.equal(item.timeTo, null);
  assert.match(places(item), /Северн/);
  assert.match(places(item), /Испытател/);
  assert.equal(
    outages("https://t.me/tvsmoru/3614").some((entry) => entry.type === "water"),
    false,
  );
});

test("реальные тексты: холодная вода в Балсунихе, вся улица Маяковского", () => {
  const item = ofType("https://t.me/tvsmoru/3597", "water");
  assert.deepEqual(item.dates, ["2026-02-25"]);
  assert.equal(item.timeFrom, "11:30");
  assert.match(places(item), /Балсуних/);
  assert.match(places(item), /Маяковского/);
  assert.match(places(item), /вся улица/);
});

test("реальные тексты: ХВС 10 февраля с 9:00 до 12:00, четыре улицы", () => {
  const item = ofType("https://t.me/tvsmoru/3575", "water");
  assert.deepEqual(item.dates, ["2026-02-10"]);
  assert.equal(item.timeFrom, "09:00");
  assert.equal(item.timeTo, "12:00");
  for (const street of ["Первомайск", "Гогол", "Пушкин", "Мичурин"]) {
    assert.match(places(item), new RegExp(street));
  }
});

test("реальные тексты: ХВС и ГВС на Новой Жизни, дома 8 и 8А", () => {
  const item = ofType("https://t.me/tvsmoru/3572", "water");
  assert.deepEqual(item.dates, ["2026-02-06"]);
  assert.equal(item.timeFrom, "10:00");
  assert.match(places(item), /Новая Жизнь/);
  assert.match(places(item), /8А/);
  assert.equal(
    outages("https://t.me/tvsmoru/3572").some((entry) => entry.type === "heat"),
    false,
  );
});

test("реальные тексты: плановое отключение света 7 декабря, два слота", () => {
  const list = outages("https://t.me/Push_kaa/42488").filter((item) => item.type === "power");
  assert.equal(list.length, 2);
  assert.ok(list.every((item) => item.dates.includes("2026-12-07")));
  assert.deepEqual(list.map((item) => [item.timeFrom, item.timeTo]).sort(), [
    ["08:00", "17:00"],
    ["10:30", "16:00"],
  ]);
  assert.equal(list[0]?.type, "power");
});

test("реальные тексты: отопление и горячая вода с заниженными параметрами", () => {
  const list = outages("https://t.me/Push_kaa/42479");
  const heat = list.find((item) => item.type === "heat");
  const water = list.find((item) => item.type === "water");
  assert.ok(heat && water);
  assert.ok(heat.dates.includes("2026-12-04"));
  assert.ok(heat.dates.includes("2026-12-05"));
  assert.equal(heat.timeFrom, "19:10");
  assert.equal(heat.timeTo, "02:00");
  assert.equal(
    list.some((item) => item.type === "gas"),
    false,
  );
});

test("реальные тексты: концерт медиков 5 декабря в 13:00, вход свободный", () => {
  const post = row("https://t.me/krasno_online/9043");
  const events = extractAfisha(post.text, post.date);
  assert.equal(events.length, 1);
  assert.equal(events[0]?.date, "2026-12-05");
  assert.equal(events[0]?.time, "13:00");
  assert.match(events[0]?.place ?? "", /ГДК/);
  assert.equal(events[0]?.price, "вход свободный");
  assert.match(events[0]?.title ?? "", /Концерт|ФМБА|сердц/i);
});

test("реальные тексты: кино «Сказочные выходные», три сеанса", () => {
  const post = row("https://t.me/krasno_online/9045");
  const events = extractAfisha(post.text, post.date).sort((a, b) => a.date.localeCompare(b.date));
  assert.deepEqual(
    events.map((event) => [event.date, event.time]),
    [
      ["2026-12-04", "20:00"],
      ["2026-12-05", "15:30"],
      ["2026-12-06", "16:30"],
    ],
  );
  assert.equal(events[0]?.title, "Сказочные выходные");
  assert.match(events[0]?.place ?? "", /ГДК/);
});

test("реальные тексты: концерт «от сердца к сердцу» сегодня в 13:00", () => {
  const post = row("https://t.me/krasnogdk/10365");
  const events = extractAfisha(post.text, post.date);
  assert.equal(events.length, 1);
  assert.equal(events[0]?.date, "2026-12-05");
  assert.equal(events[0]?.time, "13:00");
  assert.match(events[0]?.place ?? "", /ГДК/);
  assert.equal(events[0]?.price, "вход свободный");
});

test("реальные тексты: Щелкунчик 15 декабря в 18:00, цена в афише", () => {
  const post = row("https://t.me/krasnogdk/10353");
  const events = extractAfisha(post.text, post.date);
  assert.equal(events.length, 1);
  assert.equal(events[0]?.title, "ЩЕЛКУНЧИК");
  assert.equal(events[0]?.date, "2026-12-15");
  assert.equal(events[0]?.time, "18:00");
  assert.match(events[0]?.place ?? "", /ГДК/);
  assert.match(events[0]?.price ?? "", /1300/);
});

test("реальные тексты: «Мелодии зимы» 20 декабря в 14:00", () => {
  const post = row("https://t.me/krasnogdk/10352");
  const events = extractAfisha(post.text, post.date);
  assert.equal(events.length, 1);
  assert.match(events[0]?.title ?? "", /МЕЛОДИИ ЗИМЫ/);
  assert.equal(events[0]?.date, "2026-12-20");
  assert.equal(events[0]?.time, "14:00");
  assert.match(events[0]?.place ?? "", /ГДК/);
});

test("реальные тексты: мастер-класс «Снежный шар» в Банном лесу", () => {
  const post = row("https://t.me/dklenina/13008");
  const events = extractAfisha(post.text, post.date);
  assert.equal(events.length, 1);
  assert.equal(events[0]?.title, "Снежный шар");
  assert.equal(events[0]?.date, "2026-12-06");
  assert.equal(events[0]?.time, "12:00");
  assert.match(events[0]?.place ?? "", /Банный лес/);
  assert.equal(events[0]?.price, "вход свободный");
});

test("реальные тексты: «Зимнее диско» в ДК Ленина, день продажи билетов не событие", () => {
  const post = row("https://t.me/dklenina/12992");
  const events = extractAfisha(post.text, post.date);
  assert.equal(events.length, 1);
  assert.equal(events[0]?.title, "Зимнее диско");
  assert.equal(events[0]?.date, "2026-12-19");
  assert.equal(events[0]?.time, "17:00");
  assert.match(events[0]?.place ?? "", /Ленина/);
});

test("реальные тексты: вечер музыки 13 декабря в ДК Ленина", () => {
  const post = row("https://t.me/dklenina/13009");
  const events = extractAfisha(post.text, post.date);
  assert.ok(events.some((event) => event.date === "2026-12-13"));
  assert.match(events[0]?.place ?? "", /Ленина/);
  assert.match(events[0]?.title ?? "", /Новое знакомство/);
  assert.equal(outages(post.url).length, 0);
});

test("отрицательные: жалоба на прорыв, собака, реклама, уборка снега — не слоты", () => {
  for (const url of [
    "https://t.me/kraftyou/53624",
    "https://t.me/kraftyou/53641",
    "https://t.me/kraftyou/53631",
    "https://t.me/krasno_online/9044",
    "https://t.me/dklenina/12988",
  ]) {
    assert.equal(outages(url).length, 0, url);
  }
  assert.equal(
    extractOutages(
      "В Красноармейске меняется поставщик услуг водоснабжения и водоотведения.",
      "2026-12-01T11:00:00Z",
    ).length,
    0,
  );
});

test("отрицательные: отчёт и оформление сцены — не афиша", () => {
  for (const url of [
    "https://t.me/krasno_online/9046",
    "https://t.me/kraftyou/53618",
    "https://t.me/krasnogdk/10366",
    "https://t.me/krasnogdk/10363",
    "https://t.me/dklenina/12988",
  ]) {
    const post = row(url);
    assert.equal(extractAfisha(post.text, post.date).length, 0, url);
  }
});

test("форматы дат: завтра, «с 10 до 14», понедельник, газ и возраст", () => {
  const posted = "2026-12-02T10:00:00Z";
  const water = extractOutages(
    "Уважаемые жители Красноармейска! Завтра с 9:00 до 17:00 не будет воды на проспекте Испытателей.",
    posted,
  );
  assert.equal(water[0]?.type, "water");
  assert.deepEqual(water[0]?.dates, ["2026-12-03"]);
  assert.equal(water[0]?.timeFrom, "09:00");
  assert.equal(water[0]?.timeTo, "17:00");
  assert.match(places(water[0]!), /Испытател/);

  const short = extractOutages(
    "Завтра с 10 до 14 отключение электроснабжения на улице Чкалова.",
    "2026-12-06T08:00:00Z",
  );
  assert.equal(short[0]?.type, "power");
  assert.deepEqual(short[0]?.dates, ["2026-12-07"]);
  assert.equal(short[0]?.timeFrom, "10:00");
  assert.equal(short[0]?.timeTo, "14:00");

  const road = extractOutages(
    "В понедельник перекрыто движение по улице Чкалова, проезд закрыт до вечера.",
    posted,
  );
  assert.equal(road[0]?.type, "road");
  assert.deepEqual(road[0]?.dates, ["2026-12-07"]);
  assert.match(places(road[0]!), /Чкалова/);

  const gas = extractOutages(
    "7 декабря с 9:00 до 17:00 отключение газа на улице Свердлова.",
    "2026-12-06T08:00:00Z",
  );
  assert.equal(gas[0]?.type, "gas");
  assert.deepEqual(gas[0]?.dates, ["2026-12-07"]);
  assert.equal(gas[0]?.timeFrom, "09:00");

  const show = extractAfisha(
    "Приглашаем на концерт «Старые романсы» 8 декабря в 16:00 в ГДК. 6+. Билеты 500 руб.",
    "2026-12-06T08:00:00Z",
  );
  assert.equal(show[0]?.title, "Старые романсы");
  assert.equal(show[0]?.date, "2026-12-08");
  assert.equal(show[0]?.time, "16:00");
  assert.equal(show[0]?.age, "6+");
  assert.match(show[0]?.price ?? "", /500/);
  assert.match(show[0]?.place ?? "", /ГДК/);
});
