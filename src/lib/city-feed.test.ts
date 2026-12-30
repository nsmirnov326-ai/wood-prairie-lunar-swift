import assert from "node:assert/strict";
import test from "node:test";
import { buildDigest, dedupe, fallbackHeadline, fingerprint, withoutRepeatedHeadline } from "./city-feed.ts";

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
        scope: "city",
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
        scope: "district",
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
  assert.match(digest.slots.water.line, /Красноармейска/);
  assert.equal(digest.slots.water.line.endsWith("…"), false);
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
  assert.equal(
    classify("Жители обсуждают, можно ли приводить больных детей на утренники 27 декабря."),
    "news",
  );
  assert.equal(classify("Приглашаем на ёлку 27 декабря, вход свободный. Возьмите воду."), "afisha");
});

test("kraftyou posts about the bot stay out, lookalike words pass", async () => {
  const { keepPost, kraftyouBotPost } = await import("./city-feed.ts");
  const post = (text: string, source = "kraftyou") => ({
    id: `${source}/1`,
    at: "2026-12-03T10:00:00Z",
    text,
    url: `https://t.me/${source}/1`,
    source,
    sourceTitle: source,
  });
  for (const text of [
    "Жалуются в боте: во дворе на Чкалова снова не горит фонарь у арки.",
    "Поделились в боте: жители просят починить лавку у подъезда на Чкалова.",
    "Нам прислали в бот: во дворе на Чкалова открыли новую детскую площадку.",
    "Сообщение из бота: на проспекте Испытателей не работает светофор у школы.",
    "Передали БОТУ жалобу: во дворе на Чкалова не убран снег у подъезда.",
    "Жители написали ботом: во дворе на Чкалова снова течёт труба у арки.",
  ]) {
    assert.equal(kraftyouBotPost("kraftyou", "", text), true);
    assert.equal(keepPost(post(text), "city"), false);
  }
  for (const text of [
    "Во дворе на Чкалова закончили работу по ремонту фонаря у арки дома.",
    "В субботу во дворе на Чкалова пройдёт встреча жителей у детской площадки.",
    "Жители проявили заботу о дворе на Чкалова и сами починили лавку у арки.",
    "Во дворе на Чкалова починили фонарь у арки, жители просили об этом осенью.",
  ]) {
    assert.equal(kraftyouBotPost("kraftyou", "", text), false);
    assert.equal(keepPost(post(text), "city"), true);
  }
  assert.equal(kraftyouBotPost("krasnonews", "", "Жалуются в боте: во дворе на Чкалова не горит фонарь."), false);
  assert.equal(
    keepPost(post("Жалуются в боте: во дворе на Чкалова снова не горит фонарь у арки.", "krasnonews"), "city"),
    true,
  );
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
  assert.equal(keepPost(post(bare), "district"), true);
  assert.equal(keepPost(post(bare), "city"), true);
  assert.equal(keepPost(post(bare), "region"), false);
  assert.equal(keepPost(post(bare), "federal"), false);
  const address =
    "Коммунальщики несколько месяцев не могут устранить прорыв водопровода на Испытателей, 19. Вода течет по проезду.";
  assert.equal(keepPost(post(address), "region"), true);
  const forest =
    "В лесопарке «Банный лес» зажглась главная ёлка, дети пришли со своими родителями и Дедом Морозом.";
  assert.equal(keepPost(post(forest), "region"), true);
  const ad =
    "Реклама. Промокод на скидку в Красноармейске на проспекте Испытателей, успейте купить сегодня вечером.";
  assert.equal(keepPost(post(ad), "city"), false);
  assert.equal(keepPost(post("Красноармейск сегодня."), "city"), false);
  const war =
    "Бои в Покровске продолжаются, Красноармейск ДНР, сводки с красноармейского направления за сутки.";
  assert.equal(keepPost(post(war), "city"), false);
  const localOnly =
    "Завтра в девятнадцать ноль ноль во дворе зажгут ёлку, приходите с детьми и термосами.";
  assert.equal(keepPost(post(localOnly), "city"), true);
  assert.equal(keepPost(post(localOnly), "district"), false);
  const pushilin =
    "Пушилин: из Константиновки и Красноармейска вывезли жителей, эвакуация продолжается вторые сутки.";
  assert.equal(keepPost(post(pushilin), "district"), false);
  assert.equal(keepPost(post(pushilin), "city"), false);
  const highway =
    "В ДТП со школьным автобусом на Красноармейском шоссе у поворота в сторону Левково никто не пострадал.";
  assert.equal(keepPost(post(highway), "district"), false);
  assert.equal(keepPost(post(highway), "region"), false);
  const otherStreet =
    "На Красноармейской улице в Мытищах открыли магазин, жители соседних домов уже заходят за покупками.";
  assert.equal(keepPost(post(otherStreet), "city"), false);
  assert.equal(keepPost(post(otherStreet), "district"), false);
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
    "mkdvostok",
      "riamo",
      "regions",
      "krasnoarmru",
      "gorodkrasnoarmeysk",
      "library_krasno",
      "moykrasnoarmeysk",
    ],
  );
  assert.equal(sources.find((source) => source.source === "kraftyou")?.scope, "city");
  assert.equal(sources.find((source) => source.source === "krasno_online")?.scope, "city");
  assert.equal(sources.find((source) => source.source === "krasnogdk")?.scope, "city");
  assert.equal(sources.find((source) => source.source === "dklenina")?.scope, "city");
  assert.equal(sources.find((source) => source.source === "Push_kaa")?.scope, "district");
  assert.equal(sources.find((source) => source.source === "tvsmoru")?.scope, "region");
  assert.equal(sources.find((source) => source.source === "riamo")?.scope, "region");
  assert.equal(sources.find((source) => source.source === "regions")?.scope, "district");
  assert.equal(sources.find((source) => source.source === "kraftyou")?.type, "telegram");
  assert.equal(sources.find((source) => source.source === "krasnogdk")?.pages, 2);
  assert.equal(sources.find((source) => source.source === "Push_kaa")?.pages, 2);
  assert.equal(sources.find((source) => source.source === "tvsmoru")?.type, "telegram");
  assert.equal(sources.find((source) => source.source === "tvsmoru")?.pages, 2);
  assert.equal(sources.find((source) => source.source === "riamo")?.type, "html");
  assert.equal(sources.find((source) => source.source === "riamo")?.adapter, "riamo");
  assert.equal(sources.find((source) => source.source === "riamo")?.url, "https://riamo.ru/tag/krasnoarmejsk/");
  assert.equal(sources.find((source) => source.source === "regions")?.adapter, "regions");
  assert.equal(sources.find((source) => source.source === "regions")?.url, "https://regions.ru/pushkino");
  assert.equal(sources.find((source) => source.source === "regions")?.pages, 1);
  assert.equal(sources.find((source) => source.source === "krasnoarmru")?.type, "vk");
  assert.equal(sources.find((source) => source.source === "krasnoarmru")?.domain, "krasnoarmru");
  assert.equal(sources.find((source) => source.source === "krasnoarmru")?.title, "Красноармейск.ру (ВК)");
  assert.equal(sources.find((source) => source.source === "gorodkrasnoarmeysk")?.url, "https://vk.ru/gorodkrasnoarmeysk");
  assert.equal(sources.find((source) => source.source === "library_krasno")?.title, "Библиотеки Красноармейска (ВК)");
  assert.equal(
    sources.find((source) => source.source === "moykrasnoarmeysk")?.title,
    "Красноармейск — мой родной и любимый! (ВК)",
  );
  assert.ok(!sources.some((source) => source.source === "krasnoarm_in"));
});

test("a headline is the first line, not the next paragraph glued on and cut", () => {
  const text = [
    "Главную дорогу Красноармейска защитят от выезда автомобилей на встречку",
    "",
    "На одной из самых оживленных дорог Красноармейска завершаются работы по установке разделителя.",
  ].join("\n");
  const title = fallbackHeadline(text);
  assert.match(title, /встречку$/);
  assert.equal(title.includes("завершаются"), false);
  assert.equal(title.endsWith("…"), false);
  const body = withoutRepeatedHeadline(title, text);
  assert.match(body, /^На одной/);
  assert.equal(body.includes("Главную дорогу"), false);
});

test("a long opening line is cut on a word and does not end with an ellipsis", () => {
  const title = fallbackHeadline(`${"Очень длинный заголовок ".repeat(8)}без точки в конце`);
  assert.ok(title.length <= 90, title);
  assert.equal(title.endsWith("…"), false);
  assert.equal(/\s$/.test(title), false);
});
