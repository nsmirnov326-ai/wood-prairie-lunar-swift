import { archiveHref } from "./archive/query.ts";
import assert from "node:assert/strict";
import test from "node:test";
import type { CityDigest, CityItem, DigestAfisha, DigestOutage } from "./city-feed.ts";
import { ARTICLES, EVENTS, OUTAGES } from "./content.ts";
import {
  EMPTY_EVENTS,
  EMPTY_OUTAGES,
  alsoLine,
  eventMeta,
  moscowStamp,
  outageWhen,
  pagesFromDigest,
  presentDigest,
  selectDigest,
  sourceImage,
  staticPages,
} from "./digest-view.ts";

const NOW = Date.parse("2026-12-07T09:30:00.000Z");

function item(
  partial: Partial<CityItem> & Pick<CityItem, "id" | "at" | "url" | "title">,
): CityItem {
  return {
    text: partial.title,
    source: "kraftyou",
    sourceTitle: "Крафт",
    image: null,
    forwardedFrom: null,
    kind: "news",
    lead: partial.title,
    fingerprint: partial.id,
    alsoReported: [],
    dedup: { clusterId: partial.id, stage: "none", score: 0, borderline: false },
    ...partial,
  };
}

function outage(partial: Partial<DigestOutage> & Pick<DigestOutage, "type" | "url">): DigestOutage {
  return {
    dates: [],
    timeFrom: null,
    timeTo: null,
    places: [],
    title: "Отключение",
    source: "kraftyou",
    alsoReported: [],
    dedup: { clusterId: partial.url, stage: "none", score: 0, borderline: false },
    ...partial,
  };
}

function event(
  partial: Partial<DigestAfisha> & Pick<DigestAfisha, "title" | "date" | "url">,
): DigestAfisha {
  return {
    time: null,
    place: null,
    age: null,
    price: null,
    source: "krasnogdk",
    alsoReported: [],
    dedup: { clusterId: partial.url, stage: "none", score: 0, borderline: false },
    ...partial,
  };
}

function digest(partial: Partial<CityDigest> = {}): CityDigest {
  return {
    updatedAt: "2026-12-07T09:30:00.000Z",
    dropped: 2,
    sources: [{ id: "kraftyou", title: "Крафт", ok: true }],
    items: [],
    slots: {
      water: { state: "no", line: "Свежих сообщений о воде нет" },
      power: { state: "no", line: "Свежих сообщений о свете нет" },
      road: { state: "no", line: "Свежих сообщений о дорогах нет" },
    },
    events: [],
    outages: [],
    afisha: [],
    dedupStats: {
      before: 0,
      after: 0,
      clusters: 0,
      borderline: 0,
      stages: { exact: 0, fact: 0, fuzzy: 0 },
      outagesBefore: 0,
      outagesAfter: 0,
      afishaBefore: 0,
      afishaAfter: 0,
      examples: [],
      borderlineExamples: [],
    },
    ...partial,
  };
}

test("moscow clock is Europe/Moscow", () => {
  assert.equal(moscowStamp(NOW), "2026-12-07T12:30");
});

test("maps source fields and does not invent the missing ones", () => {
  assert.equal(sourceImage("https://cdn.example/a.jpg"), "https://cdn.example/a.jpg");
  assert.equal(sourceImage("http://cdn.example/a.jpg"), "http://cdn.example/a.jpg");
  assert.equal(sourceImage("javascript:alert(1)"), null);
  assert.equal(sourceImage("/local.png"), null);
  assert.equal(sourceImage(null), null);
  assert.equal(
    alsoLine("Крафт", [
      { source: "Крафт" },
      { source: "Администрация округа" },
      { source: "Krasno Online" },
      { source: "Администрация округа" },
    ]),
    "Также писали: Администрация округа, Krasno Online",
  );

  const pages = presentDigest(
    digest({
      items: [
        item({
          id: "old",
          at: "2026-12-06T08:00:00Z",
          url: "https://t.me/kraftyou/1",
          title: "Старая новость про двор на Испытателей и качели",
          kind: "news",
          image: "javascript:nope",
        }),
        item({
          id: "new",
          at: "2026-12-07T08:00:00Z",
          url: "https://t.me/kraftyou/2",
          title: "Свежая новость: во дворе на Чкалова починили фонарь у арки",
          lead: "Фонарь снова горит.",
          kind: "news",
          sourceTitle: "Крафт",
          image: "https://cdn.example/lamp.jpg",
          alsoReported: [
            {
              source: "Администрация округа",
              url: "https://t.me/Push_kaa/3",
              title: "Фонарь",
              publishedAt: "2026-12-07T07:00:00Z",
            },
          ],
        }),
      ],
      outages: [
        outage({
          type: "water",
          url: "https://t.me/kraftyou/2",
          title: "Не будет горячей воды на улице Чкалова",
          dates: ["2026-12-08"],
          timeFrom: "09:00",
          timeTo: "17:00",
          places: ["улица Чкалова"],
          alsoReported: [
            {
              source: "ТеплоВодоСнабжение",
              url: "https://t.me/tvsmoru/4",
              title: "ГВС",
              publishedAt: "2026-12-07T06:00:00Z",
            },
          ],
        }),
        outage({
          type: "power",
          url: "https://t.me/kraftyou/10",
          title: "Отключение",
          dates: ["2026-12-09"],
          places: [],
        }),
      ],
      afisha: [
        event({
          title: "Старые романсы",
          date: "2026-12-08",
          url: "https://t.me/krasnogdk/5",
          time: "16:00",
          place: null,
          price: null,
          age: null,
        }),
      ],
    }),
    NOW,
  );

  assert.deepEqual(
    pages.news.map((row) => row.id),
    ["new", "old"],
  );
  const fresh = pages.news[0];
  assert.equal(fresh?.href, archiveHref("new", fresh?.title));
  assert.equal(fresh?.external, false);
  assert.equal(fresh?.image, "https://cdn.example/lamp.jpg");
  assert.equal(fresh?.also, "Также писали: Администрация округа");
  assert.equal(fresh?.lead, "Фонарь снова горит.");
  assert.equal(pages.news[1]?.image, null);

  const hot = pages.outages[0];
  assert.equal(hot?.title, "Горячая вода");
  assert.equal(hot?.place, "улица Чкалова");
  assert.equal(hot?.when, "Завтра");
  assert.equal(hot?.time, "9:00–17:00");
  assert.equal(hot?.href, archiveHref("new"));
  assert.equal(hot?.external, false);
  assert.match(hot?.also ?? "", /ТеплоВодоСнабжение/);
  assert.equal(outageWhen(hot ?? { when: null, time: null }), "Завтра, 9:00–17:00");

  const dark = pages.outages[1];
  assert.equal(dark?.title, "Свет");
  assert.equal(dark?.place, null);
  assert.equal(dark?.time, null);
  assert.equal(outageWhen(dark ?? { when: null, time: null }).includes(":"), false);

  const concert = pages.events[0];
  assert.equal(concert?.title, "Старые романсы");
  assert.equal(concert?.time, "16:00");
  assert.equal(concert?.place, null);
  assert.equal(concert?.price, null);
  assert.equal(concert?.age, null);
  assert.equal(concert?.href, null);
  assert.equal(concert?.external, false);
  assert.equal(
    eventMeta(concert ?? { weekday: null, time: null, place: null, price: null, age: null }),
    eventMeta({
      weekday: concert?.weekday ?? null,
      time: "16:00",
      place: null,
      price: null,
      age: null,
    }),
  );
  assert.equal(eventMeta(concert!).includes("руб"), false);
  assert.doesNotMatch(eventMeta(concert!), /Дом культуры|набережн/i);
});

test("sorts outages current then upcoming and hides expired", () => {
  const pages = presentDigest(
    digest({
      outages: [
        outage({
          type: "water",
          url: "https://t.me/a/1",
          title: "Вода",
          dates: ["2026-12-06"],
          timeFrom: "09:00",
          timeTo: "18:00",
          places: ["вчера"],
        }),
        outage({
          type: "water",
          url: "https://t.me/a/2",
          title: "Вода",
          dates: ["2026-12-07"],
          timeFrom: "09:00",
          timeTo: "11:00",
          places: ["утро"],
        }),
        outage({
          type: "power",
          url: "https://t.me/a/3",
          title: "Свет",
          dates: ["2026-12-07"],
          timeFrom: "10:00",
          timeTo: "15:00",
          places: ["сейчас"],
        }),
        outage({
          type: "heat",
          url: "https://t.me/a/4",
          title: "Тепло",
          dates: ["2026-12-07"],
          timeFrom: "18:00",
          timeTo: "20:00",
          places: ["вечером"],
        }),
        outage({
          type: "gas",
          url: "https://t.me/a/5",
          title: "Газ",
          dates: ["2026-12-08"],
          timeFrom: "09:00",
          timeTo: "12:00",
          places: ["завтра"],
        }),
        outage({
          type: "water",
          url: "https://t.me/a/6",
          title: "Вода",
          dates: [],
          timeFrom: "10:00",
          timeTo: "12:00",
          places: ["без даты"],
        }),
        outage({
          type: "road",
          url: "https://t.me/a/7",
          title: "Перекрытие",
          dates: ["2026-12-07"],
          timeFrom: "10:00",
          timeTo: "18:00",
          places: ["тупик"],
        }),
        outage({
          type: "water",
          url: "https://t.me/a/8",
          title: "Вода",
          dates: ["2026-12-07"],
          timeFrom: "22:00",
          timeTo: "06:00",
          places: ["ночь"],
        }),
      ],
    }),
    NOW,
  );
  assert.deepEqual(
    pages.outages.map((row) => row.place),
    ["сейчас", "вечером", "ночь", "завтра", "без даты"],
  );
  assert.equal(pages.outages[0]?.when, "Сегодня");
  assert.equal(
    pages.outages.some(
      (row) => row.place === "вчера" || row.place === "утро" || row.place === "тупик",
    ),
    false,
  );
});

test("overnight outage stays current after midnight and drops after the end", () => {
  const night = digest({
    outages: [
      outage({
        type: "water",
        url: "https://t.me/a/night",
        title: "Холодная вода",
        dates: ["2026-12-07"],
        timeFrom: "22:00",
        timeTo: "06:00",
        places: ["Чкалова"],
      }),
    ],
  });
  const during = presentDigest(night, Date.parse("2026-12-07T22:30:00.000Z"));
  assert.equal(during.outages.length, 1);
  assert.equal(during.outages[0]?.title, "Холодная вода");
  const after = presentDigest(night, Date.parse("2026-12-08T03:30:00.000Z"));
  assert.equal(after.outages.length, 0);
  assert.equal(after.emptyOutages, EMPTY_OUTAGES);
});

test("hides past afisha and sorts the rest ascending by Moscow time", () => {
  const pages = presentDigest(
    digest({
      afisha: [
        event({
          title: "Вчера",
          date: "2026-12-06",
          time: "19:00",
          url: "https://t.me/e/1",
          place: "ДК",
        }),
        event({
          title: "Утро",
          date: "2026-12-07",
          time: "10:00",
          url: "https://t.me/e/2",
          place: "ДК",
        }),
        event({
          title: "Вечер",
          date: "2026-12-07",
          time: "19:00",
          url: "https://t.me/e/3",
          price: "500 руб.",
          age: "6+",
        }),
        event({
          title: "Весь день",
          date: "2026-12-07",
          url: "https://t.me/e/4",
          place: "площадь",
        }),
        event({
          title: "Завтра",
          date: "2026-12-08",
          url: "https://t.me/e/5",
          place: "ДК Ленина",
          price: "вход свободный",
        }),
        event({ title: "Послезавтра", date: "2026-12-09", time: "11:00", url: "https://t.me/e/6" }),
        event({ title: "", date: "2026-12-10", url: "https://t.me/e/7" }),
        event({ title: "Кривая дата", date: "в субботу", url: "https://t.me/e/8" }),
      ],
    }),
    NOW,
  );
  assert.deepEqual(
    pages.events.map((row) => row.title),
    ["Весь день", "Вечер", "Завтра", "Послезавтра"],
  );
  const evening = pages.events[1];
  assert.equal(evening?.time, "19:00");
  assert.equal(evening?.price, "500 ₽");
  assert.equal(evening?.age, "6+");
  assert.equal(evening?.place, null);
  assert.match(eventMeta(evening!), /19:00, 500 ₽, 6\+/);
  const tomorrow = pages.events[2];
  assert.equal(tomorrow?.place, "ДК Ленина");
  assert.equal(tomorrow?.price, "Бесплатно");
  assert.equal(tomorrow?.time, null);
  assert.equal(pages.emptyEvents, EMPTY_EVENTS);
});

test("an event dated yesterday in Moscow is past even if UTC is still that day", () => {
  const pages = presentDigest(
    digest({
      afisha: [
        event({ title: "Ночной", date: "2026-12-06", url: "https://t.me/e/9", place: "ДК" }),
      ],
    }),
    Date.parse("2026-12-06T21:30:00.000Z"),
  );
  assert.equal(pages.events.length, 0);
});

test("empty live digest keeps the empty line and does not fall back to samples", () => {
  const pages = presentDigest(
    digest({ sources: [{ id: "kraftyou", title: "Крафт", ok: true }] }),
    NOW,
  );
  assert.equal(pages.origin, "live");
  assert.equal(pages.outages.length, 0);
  assert.equal(pages.events.length, 0);
  assert.equal(pages.news.length, 0);
  assert.equal(pages.emptyOutages, "Плановых отключений не заявлено");
  assert.equal(JSON.stringify(pages).includes("Образец"), false);
  assert.equal(JSON.stringify(pages).includes("учебн"), false);
});

test("static fallback is content.ts, cache prefers the last good digest", () => {
  const pages = staticPages(NOW);
  assert.equal(pages.origin, "static");
  assert.equal(pages.news.length, ARTICLES.length);
  assert.equal(pages.news[0]?.title, ARTICLES[0]?.title);
  assert.equal(pages.outages.length, OUTAGES.length);
  assert.equal(pages.events.length, EVENTS.length);
  assert.equal(pages.outages[0]?.place, OUTAGES[0]?.place);
  assert.equal(pages.events[0]?.day, EVENTS[0]?.date);
  assert.equal(pages.banner, "Демо-выпуск, факты учебные");
  assert.equal(pages.notices.length, 1);
  assert.equal(pages.notices[0]?.href, "/news/demo-otklyuchenie-vody");

  const good = digest({
    items: [
      item({
        id: "kept",
        at: "2026-12-07T08:00:00Z",
        url: "https://t.me/kraftyou/2",
        title: "Живая новость про фонарь у Московских ворот",
      }),
    ],
  });
  const failed = digest({ sources: [{ id: "kraftyou", title: "Крафт", ok: false }] });
  assert.deepEqual(selectDigest(null, failed, false), { digest: null, origin: "static" });
  assert.deepEqual(selectDigest(null, null, true), { digest: null, origin: "static" });
  assert.equal(selectDigest(good, failed, false).origin, "cache");
  assert.equal(selectDigest(good, null, true).digest?.items[0]?.id, "kept");
  assert.equal(selectDigest(null, good, false).origin, "live");

  const cached = pagesFromDigest(good, "cache", NOW);
  assert.equal(cached.origin, "cache");
  assert.equal(cached.news[0]?.title.includes("фонарь"), true);
  assert.match(cached.banner, /Сохранённый выпуск/);
  const fallen = pagesFromDigest(null, "static", NOW);
  assert.equal(fallen.origin, "static");
  assert.equal(fallen.news[0]?.id, "kak-ustroen-vypusk");
  const liveEmpty = pagesFromDigest(digest(), "live", NOW);
  assert.equal(liveEmpty.outages.length, 0);
  assert.notEqual(liveEmpty.outages[0]?.title, OUTAGES[0]?.title);
});
