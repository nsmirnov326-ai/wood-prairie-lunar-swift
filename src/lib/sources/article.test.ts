import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { FeedBatch } from "../city-feed.ts";
import { buildDigest, keepPost } from "../city-feed.ts";
import { createMemoryKv } from "../llm/kv.ts";
import { articleSection, isForeignArticleUrl, parseArticlePage } from "./article.ts";
import { articleKey, fileArticleStore, kvArticleStore } from "./article-store.ts";
import { ARTICLE_FETCH_CAP, enrichHtmlArticles, expandSnippet, isFullArticleUrl } from "./enrich.ts";
import type { ArticleStore } from "./article-store.ts";
import { isBlockedFetchUrl } from "./load.server.ts";

const RIAMO = `<html><head>
<meta property="og:title" content="Снесли дом | РИАМО">
<meta property="og:image" content="https://cdn.example/logo.svg">
</head><body>
<article>
<h1>В Красноармейске снесли аварийный дом</h1>
<p>Фото - © Пресс-служба администрации городского округа Пушкинский</p>
<img src="https://cdn.example/logo.svg" width="32" height="32" alt="logo">
<img width="1920" height="1080" srcset="https://media.riamo.ru/small.webp 658w, https://media.riamo.ru/large.webp 1920w">
<p>Аварийный жилой дом на улице Лермонтова в Красноармейске Московской области демонтировали, а участок очистили от строительного мусора.</p>
<p>Жильцы переехали на Краснофлотскую. Дальше участок останется у города.</p>
<p>Как вам материал?</p>
<p>0</p>
</article>
<img src="https://cdn.example/related-story.jpg" width="800" height="600">
</body></html>`;

const REGIONS = `<html><head>
<meta property="og:image" content="https://media.multiadminka.ru/article.jpg">
</head><body>
<article class="story">
<h1>Производитель из Красноармейска</h1>
<p>Предприятие из Красноармейска, где работают около шестисот человек, выпускает бытовую химию и вышло в федеральный финал премии.</p>
<p>Читайте также другие новости округа на главной странице.</p>
</article></body></html>`;

test("РИАМО: основной текст и оригинальное фото, без логотипа и чужой картинки", () => {
  const parsed = parseArticlePage(RIAMO, "https://riamo.ru/news/nedvizhimost/dom/");
  assert.ok(parsed);
  assert.match(parsed.text, /снесли аварийный дом/);
  assert.match(parsed.text, /Краснофлотскую/);
  assert.doesNotMatch(parsed.text, /Фото -/);
  assert.doesNotMatch(parsed.text, /Как вам материал/);
  assert.equal(parsed.image, "https://media.riamo.ru/large.webp");
});

test("REGIONS: текст статьи и og:image источника", () => {
  const parsed = parseArticlePage(REGIONS, "https://regions.ru/pushkino/obshchestvo/himia");
  assert.ok(parsed);
  assert.match(parsed.text, /около шестисот человек/);
  assert.doesNotMatch(parsed.text, /Читайте также/);
  assert.equal(parsed.image, "https://media.multiadminka.ru/article.jpg");
  assert.equal(parseArticlePage("<html><p>нет статьи</p></html>", "https://riamo.ru/x"), null);
});

function batch(
  source: string,
  posts: FeedBatch["posts"],
  scope: FeedBatch["scope"] = "region",
): FeedBatch {
  return { source, title: source, scope, posts };
}

const PASS = "https://riamo.ru/news/gorod/sneg/";
const PASS_OLD = "https://riamo.ru/news/gorod/staroe/";
const OTHER = "https://riamo.ru/news/gorod/ivan/";
const REGION = "https://regions.ru/pushkino/obshchestvo/himia";

function lead(city: string): string {
  return `${city} Коммунальные службы вышли убирать снег после сильного ночного снегопада, дворы ещё не дочищены.`;
}

test("полный текст только у прошедших геокодер, с лимитом, кэшем и префиксом krasno:", async () => {
  assert.ok(ARTICLE_FETCH_CAP <= 4);
  assert.equal(isBlockedFetchUrl("https://adm-pushkino.ru/news"), true);
  assert.equal(isBlockedFetchUrl("https://vk.com/wall1"), true);
  assert.equal(isFullArticleUrl("riamo", "https://riamo.ru/tag/krasnoarmejsk/"), false);
  assert.equal(isFullArticleUrl("kraftyou", PASS), false);

  const seen: string[] = [];
  const keys: string[] = [];
  const memory = createMemoryKv();
  const store = kvArticleStore({
    get: (key) => {
      keys.push(key);
      return memory.get(key);
    },
    set: (key, value, mode) => {
      keys.push(key);
      return memory.set(key, value, mode);
    },
    compareDel: (key, token) => memory.compareDel(key, token),
  });
  const htmlFor = (url: string) =>
    url === REGION
      ? REGIONS
      : RIAMO.replace("В Красноармейске снесли аварийный дом", `Материал ${url}`);

  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    seen.push(url);
    assert.equal(/adm-pushkino\.ru|vk\.com|t\.me/i.test(url), false);
    if (url === PASS_OLD) {
      const blocked = new Response(RIAMO, { status: 200 });
      Object.defineProperty(blocked, "url", { value: "https://adm-pushkino.ru/away" });
      return blocked;
    }
    return new Response(htmlFor(url), { status: 200 });
  };

  const batches: FeedBatch[] = [
    batch("riamo", [
      {
        id: "new",
        at: "2026-12-08T09:00:00Z",
        text: lead("В Красноармейске Московской области"),
        url: PASS,
        source: "riamo",
        sourceTitle: "РИАМО",
      },
      {
        id: "old",
        at: "2026-12-07T09:00:00Z",
        text: lead("В Красноармейске Московской области"),
        url: PASS_OLD,
        source: "riamo",
        sourceTitle: "РИАМО",
      },
      {
        id: "other",
        at: "2026-12-08T10:00:00Z",
        text: lead("В Ивантеевке"),
        url: OTHER,
        source: "riamo",
        sourceTitle: "РИАМО",
      },
    ]),
    batch("regions", [
      {
        id: "reg",
        at: "2026-12-08T08:00:00Z",
        text: lead("Предприятие из Красноармейска Московской области"),
        url: REGION,
        source: "regions",
        sourceTitle: "REGIONS",
      },
    ]),
    batch(
      "kraftyou",
      [
        {
          id: "tg",
          at: "2026-12-08T11:00:00Z",
          text: lead("В Красноармейске Московской области"),
          url: "https://t.me/kraftyou/1",
          source: "kraftyou",
          sourceTitle: "Крафт",
        },
      ],
      "city",
    ),
  ];

  const once = await enrichHtmlArticles(batches, { fetchImpl, store, maxFetches: 1, now: 1_000 });
  assert.deepEqual(seen, [PASS]);
  assert.match(once[0]?.posts?.[0]?.text ?? "", /Материал https:\/\/riamo.ru\/news\/gorod\/sneg/);
  assert.equal(once[0]?.posts?.[0]?.image, "https://media.riamo.ru/large.webp");
  assert.equal(once[0]?.posts?.[1]?.text, batches[0]?.posts?.[1]?.text);
  assert.equal(once[0]?.posts?.[2]?.url, OTHER);
  assert.equal(seen.includes(OTHER), false);
  assert.equal(once[1]?.posts?.[0]?.text, batches[1]?.posts?.[0]?.text);
  assert.ok(keys.every((key) => key.startsWith("krasno:article:")));
  assert.equal(keys.includes(articleKey(PASS)), true);

  seen.length = 0;
  const twice = await enrichHtmlArticles(batches, { fetchImpl, store, maxFetches: 1, now: 2_000 });
  assert.deepEqual(seen, [REGION]);
  assert.match(twice[0]?.posts?.[0]?.text ?? "", /Материал/);
  assert.match(twice[1]?.posts?.[0]?.text ?? "", /шестисот/);

  seen.length = 0;
  const blockedOnly = await enrichHtmlArticles(
    [
      batch("riamo", [
        {
          id: "old",
          at: "2026-12-07T09:00:00Z",
          text: lead("В Красноармейске Московской области"),
          url: PASS_OLD,
          source: "riamo",
          sourceTitle: "РИАМО",
        },
      ]),
    ],
    { fetchImpl, store, maxFetches: 1, now: 1_500 },
  );
  assert.deepEqual(seen, [PASS_OLD]);
  assert.equal(blockedOnly[0]?.posts?.[0]?.text, lead("В Красноармейске Московской области"));
  assert.equal(blockedOnly[0]?.posts?.[0]?.image, undefined);

  seen.length = 0;
  const third = await enrichHtmlArticles(batches, { fetchImpl, store, maxFetches: 1, now: 3_000 });
  assert.deepEqual(seen, [PASS_OLD]);
  assert.match(third[0]?.posts?.[0]?.text ?? "", /Материал/);
  assert.equal(third[0]?.posts?.[1]?.text, batches[0]?.posts?.[1]?.text);

  const digest = buildDigest(third, Date.parse("2026-12-08T12:00:00Z"));
  const item = digest.items.find((row) => row.url === PASS);
  assert.ok(item);
  assert.match(item.text, /Краснофлотскую/);
  assert.equal(item.image, "https://media.riamo.ru/large.webp");
});

test("рубрика Пушкино и чужой Красноармейск читаются со страницы", () => {
  const pushkino = `<html><script type="application/ld+json">{"@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":2,"name":"Пушкино","item":"https://regions.ru/pushkino"}]}</script><article><h1>x</h1><p>${"а".repeat(80)}</p></article></html>`;
  assert.equal(articleSection(pushkino, "https://regions.ru/pushkino/obshchestvo/mediki"), "pushkino");
  const tag = `<html><a href="/tag/pushkinskij-gorodskoj-okrug/">округ</a><article><h1>x</h1><p>${"б".repeat(80)}</p></article></html>`;
  assert.equal(articleSection(tag, "https://riamo.ru/news/obschestvo/lestnitsy/"), "pushkino");
  const war = `<html><a href="/tag/dnr/">ДНР</a><a href="/tag/denis-pushilin/">Пушилин</a><article><h1>x</h1><p>${"в".repeat(80)}</p></article></html>`;
  assert.equal(
    articleSection(war, "https://riamo.ru/news/spetsoperatsija/pushilin-iz-konstantinovki/"),
    "foreign",
  );
  assert.equal(isForeignArticleUrl("https://riamo.ru/news/spetsoperatsija/pushilin/"), true);
  assert.equal(isForeignArticleUrl("https://riamo.ru/news/transport/sneg/"), false);
  const listed = `<html><article><h1>Кампания</h1><p>${"Прививочные пункты открылись в Красногорске, Красноармейске и Рузском округе, запись на прививку уже идёт.".padEnd(80, " ")}</p></article></html>`;
  assert.equal(articleSection(listed, "https://riamo.ru/news/zdravoohranenie/vaktsinatsii/"), undefined);
});

test("голое название с районной ленты дочитывается, чужая статья после этого выпадает", async () => {
  const seen: string[] = [];
  const memory = createMemoryKv();
  const store = kvArticleStore(memory);
  const localUrl = "https://regions.ru/pushkino/obshchestvo/mediki-koncert";
  const turnedUrl = "https://regions.ru/pushkino/obshchestvo/chuzhoj";
  const bare =
    "Медики Москвы и Подмосковья устроили аналог «Песни года» в Красноармейске, зал был полон.";
  const page = (title: string, extra: string) =>
    `<html><body><article><h1>${title}</h1><p>${extra}</p><p>Дальше в материале ещё несколько подробностей о том, как прошёл вечер и кто вышел на сцену.</p></article></body></html>`;
  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    seen.push(url);
    assert.equal(/adm-pushkino\.ru|vk\.com/i.test(url), false);
    if (url === turnedUrl) {
      return new Response(
        page(
          "Эвакуация",
          '<a href="/tag/dnr/">ДНР</a> Глава Донецкой Народной Республики Денис Пушилин заявил об эвакуации жителей Красноармейска и соседних посёлков.',
        ),
        { status: 200 },
      );
    }
    return new Response(
      page(
        "Концерт медиков",
        "В Красноармейске 7 декабря состоялся предновогодний концерт медицинских работников, зал городского дворца был полон.",
      ),
      { status: 200 },
    );
  };
  const batches = [
    batch(
      "regions",
      [
        {
          id: "local",
          at: "2026-12-08T10:00:00Z",
          text: bare,
          url: localUrl,
          source: "regions",
          sourceTitle: "REGIONS",
        },
        {
          id: "turned",
          at: "2026-12-08T09:00:00Z",
          text: bare,
          url: turnedUrl,
          source: "regions",
          sourceTitle: "REGIONS",
        },
      ],
      "district",
    ),
  ];
  const enriched = await enrichHtmlArticles(batches, { fetchImpl, store, maxFetches: 2, now: 5_000 });
  assert.deepEqual(seen, [localUrl, turnedUrl]);
  assert.match(enriched[0]?.posts?.[0]?.text ?? "", /городского дворца/);
  assert.equal(enriched[0]?.posts?.[0]?.section, "pushkino");
  assert.equal(enriched[0]?.posts?.[1]?.section, "foreign");
  const digest = buildDigest(enriched, Date.parse("2026-12-08T12:00:00Z"));
  assert.equal(digest.items.some((item) => item.url === localUrl), true);
  assert.equal(digest.items.some((item) => item.url === turnedUrl), false);
});

test("областной тег дочитывает голое название и пускает только пушкинскую рубрику", async () => {
  const seen: string[] = [];
  const store = kvArticleStore(createMemoryKv());
  const pushkinoUrl = "https://riamo.ru/news/obschestvo/lestnitsy/";
  const listedUrl = "https://riamo.ru/news/zdravoohranenie/vaktsinatsii/";
  const warUrl = "https://riamo.ru/news/spetsoperatsija/pushilin-iz-konstantinovki/";
  const stairs =
    "В Красноармейске лестницы чистят вручную и обрабатывают от гололеда всю эту неделю.";
  const vaccine =
    "В Подмосковье стартовала кампания по вакцинации от гриппа. Прививочные пункты открылись в Красногорске, Красноармейске и Рузском округе.";
  const pushilin =
    "Пушилин: из Константиновки и Красноармейска вывезли более 4,8 тыс жителей, эвакуация продолжается.";
  const paragraph = (body: string, tag = "") =>
    `<html><body>${tag}<article><h1>Материал</h1><p>${body}</p><p>Редакция приводит подробности к этой новости и цитирует официальное сообщение целиком.</p></article></body></html>`;
  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    seen.push(url);
    if (url === pushkinoUrl) {
      return new Response(
        paragraph(stairs, '<a href="/tag/pushkinskij-gorodskoj-okrug/">округ</a>'),
        { status: 200 },
      );
    }
    return new Response(paragraph(vaccine), { status: 200 });
  };
  const enriched = await enrichHtmlArticles(
    [
      batch("riamo", [
        {
          id: "stairs",
          at: "2026-12-06T09:00:00Z",
          text: stairs,
          url: pushkinoUrl,
          source: "riamo",
          sourceTitle: "РИАМО",
        },
        {
          id: "vax",
          at: "2026-12-05T13:00:00Z",
          text: vaccine,
          url: listedUrl,
          source: "riamo",
          sourceTitle: "РИАМО",
        },
        {
          id: "war",
          at: "2026-12-07T12:00:00Z",
          text: pushilin,
          url: warUrl,
          source: "riamo",
          sourceTitle: "РИАМО",
        },
      ]),
    ],
    { fetchImpl, store, maxFetches: 4, now: 6_000 },
  );
  assert.equal(seen.includes(warUrl), false);
  assert.equal(seen.includes(pushkinoUrl), true);
  assert.equal(seen.includes(listedUrl), true);
  const stairsPost = enriched[0]?.posts?.find((post) => post.id === "stairs");
  const vaxPost = enriched[0]?.posts?.find((post) => post.id === "vax");
  assert.equal(stairsPost?.section, "pushkino");
  assert.equal(keepPost(stairsPost!, "region"), true);
  assert.equal(keepPost(vaxPost!, "region"), false);
  const digest = buildDigest(enriched, Date.parse("2026-12-08T12:00:00Z"));
  assert.equal(digest.items.some((item) => item.url === pushkinoUrl), true);
  assert.equal(digest.items.some((item) => item.url === listedUrl), false);
  assert.equal(digest.items.some((item) => item.url === warUrl), false);
});

test("файл кэша подхватывает текст и забывает просроченный", async () => {
  let clock = 1_000;
  const file = join(mkdtempSync(join(tmpdir(), "krasno-articles-")), "articles.json");
  const store = fileArticleStore(file, () => clock);
  await store.set(
    PASS,
    { text: "Полный текст статьи про Красноармейск, достаточно длинный для карточки.", image: null, fetchedAt: clock },
    500,
  );
  assert.match((await store.get(PASS))?.text ?? "", /Полный текст/);
  clock += 600;
  assert.equal(await store.get(PASS), null);
});

test("a short RIAMO snippet is read in full, and VK or adm-pushkino are not requested", async () => {
  let calls = 0;
  const fetchImpl: typeof fetch = async (input) => {
    calls += 1;
    const url = String(input);
    assert.equal(/vk\.com|adm-pushkino\.ru/i.test(url), false);
    return new Response(RIAMO, { status: 200 });
  };
  const memory = new Map<string, string>();
  const store: ArticleStore = {
    async get(url) {
      const raw = memory.get(url);
      if (!raw) return null;
      return JSON.parse(raw) as Awaited<ReturnType<ArticleStore["get"]>>;
    },
    async set(url, body) {
      memory.set(url, JSON.stringify(body));
    },
  };
  const snippet = {
    id: "riamo:/news/gorod/sneg/",
    at: "2026-12-08T10:00:00.000Z",
    text: "В Красноармейске коротко.",
    url: PASS,
    source: "riamo",
    sourceTitle: "РИАМО",
  };
  for (const post of [
    { ...snippet, source: "vk", url: "https://vk.com/wall1" },
    { ...snippet, source: "admin", url: "https://adm-pushkino.ru/news/1" },
    { ...snippet, source: "kraftyou", url: "https://t.me/kraftyou/1" },
  ]) {
    const same = await expandSnippet(post, { fetchImpl, store });
    assert.equal(same.text, snippet.text);
  }
  assert.equal(calls, 0);
  const full = await expandSnippet(snippet, { fetchImpl, store });
  assert.match(full.text, /снесли аварийный дом/);
  assert.equal(calls, 1);
  const again = await expandSnippet(snippet, { fetchImpl, store });
  assert.equal(again.text, full.text);
  assert.equal(calls, 1);
});
