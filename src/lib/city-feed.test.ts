import assert from "node:assert/strict";
import test from "node:test";
import { buildDigest, dedupe, fingerprint } from "./city-feed.ts";

const wrap = (id: string, at: string, text: string) =>
  `<div class="tgme_widget_message_wrap"><div data-post="${id}"><time datetime="${at}"></time><div class="tgme_widget_message_text">${text}</div></div></div>`;

test("drops repeats and keeps the official copy", () => {
  const text = "Уважаемые жители Красноармейска! Воды не будет на проспекте Испытателей с 9 до 17.";
  const { items, dropped } = dedupe([
    {
      id: "krasnonews/1",
      at: "2026-12-03T08:00:00Z",
      text,
      url: "https://t.me/krasnonews/1",
      source: "krasnonews",
      sourceTitle: "Газета",
    },
    {
      id: "Push_kaa/2",
      at: "2026-12-03T07:00:00Z",
      text: text.replace("Воды", "Воды"),
      url: "https://t.me/Push_kaa/2",
      source: "Push_kaa",
      sourceTitle: "Администрация",
    },
  ]);
  assert.equal(items.length, 1);
  assert.equal(dropped, 1);
  assert.equal(items[0]?.source, "Push_kaa");
  assert.equal(items[0]?.kind, "water");
  assert.equal(fingerprint(text), fingerprint(`  ${text.toUpperCase()} `));
});

test("city filter and digest slots", () => {
  const now = Date.parse("2026-12-03T12:00:00Z");
  const digest = buildDigest(
    [
      {
        source: "krasnonews",
        title: "Новости Красноармейска",
        cityOnly: false,
        html:
          wrap(
            "krasnonews/3",
            "2026-12-03T09:00:00Z",
            "Бои в Покровске продолжаются, Красноармейск ДНР.",
          ) +
          wrap(
            "krasnonews/4",
            "2026-12-03T10:00:00Z",
            "Приглашаем на концерт в Доме культуры Красноармейска в субботу.",
          ),
      },
      {
        source: "Push_kaa",
        title: "Администрация округа",
        cityOnly: true,
        html:
          wrap(
            "Push_kaa/9",
            "2026-12-03T11:00:00Z",
            "Турнир по дзюдо прошёл в Пушкино, призы разыграли спортсмены округа.",
          ) +
          wrap(
            "Push_kaa/8",
            "2026-12-03T11:30:00Z",
            "Уважаемые жители Красноармейска! С 11:00 до 17:00 приостановлена подача воды по проспекту Испытателей.",
          ),
      },
    ],
    now,
  );
  assert.equal(
    digest.items.some((item) => item.id === "krasnonews/3"),
    false,
  );
  assert.equal(
    digest.items.some((item) => item.id === "Push_kaa/9"),
    false,
  );
  assert.equal(digest.slots.water.state, "yes");
  assert.match(digest.slots.water.line, /Испытателей/);
  assert.equal(digest.slots.power.state, "no");
  assert.equal(digest.events.length, 1);
  assert.ok(
    digest.outages.some(
      (outage) => outage.type === "water" && /Испытателей/.test(outage.places.join(" ")),
    ),
  );
  assert.equal(digest.afisha.length, 1);
  assert.match(digest.afisha[0]?.place ?? "", /ГДК|культур/i);
});

test("decodes telegram entities", async () => {
  const { decodeEntities } = await import("./city-feed.ts");
  const raw = "лесопарке &" + "quot;Банный лес&" + "quot;";
  assert.equal(decodeEntities(raw), 'лесопарке "Банный лес"');
  assert.equal(decodeEntities("&" + "amp;quot;Банный&" + "amp;quot;"), '"Банный"');
});

test("does not trip on lookalike words", async () => {
  const { classify } = await import("./city-feed.ts");
  assert.equal(
    classify("Поводов приходить в Банный лес стало больше, шары для ёлки готовы."),
    "afisha",
  );
  assert.equal(
    classify("Оплата картами «Стрелка» и «Тройка». Тарифы на проезд выросли."),
    "transport",
  );
  assert.equal(classify("Пригородные электропоезда пойдут по расписанию субботы."), "transport");
  assert.equal(classify("В Красноармейске остановлена котельная №1."), "water");
});

test("keeps ads and short posts out and uses the geocoder", async () => {
  const { keepPost } = await import("./city-feed.ts");
  const post = (text: string) => ({
    id: "t/1",
    at: "2026-12-03T10:00:00Z",
    text,
    url: "https://t.me/t/1",
    source: "kraftyou",
    sourceTitle: "Крафт",
  });
  const bare =
    "Уважаемые жители! Сегодня в Красноармейске снова сильный снегопад, дворы убирают вручную.";
  assert.equal(keepPost(post(bare), false), true);
  assert.equal(keepPost(post(bare), true), false);
  const address =
    "Коммунальщики несколько месяцев не могут устранить прорыв водопровода на Испытателей, 19. Вода течет по проезду.";
  assert.equal(keepPost(post(address), true), true);
  const forest =
    "В лесопарке «Банный лес» зажглась главная ёлка, дети пришли со своими родителями и Дедом Морозом.";
  assert.equal(keepPost(post(forest), true), true);
  const ad =
    "Реклама. Промокод на скидку в Красноармейске на проспекте Испытателей, успейте купить сегодня вечером.";
  assert.equal(keepPost(post(ad), false), false);
  assert.equal(keepPost(post("Красноармейск сегодня."), false), false);
  const war =
    "Бои в Покровске продолжаются, Красноармейск ДНР, сводки с красноармейского направления за сутки.";
  assert.equal(keepPost(post(war), false), false);
});

test("digest sources are the pipeline.json queue", async () => {
  const { pipelineSources } = await import("./city-feed.server.ts");
  const sources = pipelineSources();
  assert.deepEqual(
    sources.map((source) => source.source),
    [
      "kraftyou",
      "krasno_online",
      "krasnogdk",
      "dklenina",
      "Push_kaa",
      "tvsmoru",
      "riamo",
      "regions",
    ],
  );
  assert.equal(sources.find((source) => source.source === "Push_kaa")?.cityOnly, true);
  assert.equal(sources.find((source) => source.source === "kraftyou")?.cityOnly, false);
  assert.equal(sources.find((source) => source.source === "kraftyou")?.type, "telegram");
  assert.equal(sources.find((source) => source.source === "krasnogdk")?.pages, 2);
  assert.equal(sources.find((source) => source.source === "Push_kaa")?.pages, 2);
  assert.equal(sources.find((source) => source.source === "tvsmoru")?.cityOnly, true);
  assert.equal(sources.find((source) => source.source === "tvsmoru")?.type, "telegram");
  assert.equal(sources.find((source) => source.source === "riamo")?.type, "html");
  assert.equal(sources.find((source) => source.source === "riamo")?.adapter, "riamo");
  assert.equal(sources.find((source) => source.source === "regions")?.adapter, "regions");
  assert.equal(sources.find((source) => source.source === "regions")?.cityOnly, true);
  assert.ok(!sources.some((source) => source.source === "krasnoarm_in"));
});
