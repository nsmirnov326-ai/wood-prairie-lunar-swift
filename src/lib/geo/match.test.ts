import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { classify } from "./match.ts";
import fixture from "./fixtures/results.json" with { type: "json" };

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const matchPy = join(root, "tools/geocoder/match.py");

const AFTER: Record<string, { score: number; is_krasnoarmeysk: boolean }> = {
  "https://t.me/kraftyou/53641": { score: 0, is_krasnoarmeysk: false },
  "https://t.me/kraftyou/53624": { score: 3, is_krasnoarmeysk: true },
  "https://t.me/kraftyou/53618": { score: 5, is_krasnoarmeysk: true },
  "https://t.me/kraftyou/53613": { score: 0, is_krasnoarmeysk: false },
  "https://t.me/krasno_online/9057": { score: 3, is_krasnoarmeysk: true },
  "https://t.me/krasnogdk/10366": { score: 11, is_krasnoarmeysk: true },
  "https://t.me/krasnogdk/10355": { score: 3, is_krasnoarmeysk: true },
  "https://t.me/krasnogdk/10354": { score: 3, is_krasnoarmeysk: true },
  "https://t.me/krasnogdk/10352": { score: 6, is_krasnoarmeysk: true },
  "https://t.me/dklenina/13008": { score: 3, is_krasnoarmeysk: true },
  "https://t.me/dklenina/13000": { score: 0, is_krasnoarmeysk: false },
  "https://t.me/dklenina/12993": { score: 0, is_krasnoarmeysk: false },
  "https://t.me/Push_kaa/42472": { score: 0, is_krasnoarmeysk: false },
  "https://t.me/Push_kaa/42460": { score: 0, is_krasnoarmeysk: false },
  "https://t.me/Push_kaa/42455": { score: 5, is_krasnoarmeysk: true },
  "https://t.me/Push_kaa/42454": { score: 0, is_krasnoarmeysk: false },
};

function pythonBatch(posts: { text: string; assume_local_source: boolean }[]) {
  const run = spawnSync("python3", [matchPy, "--batch"], {
    input: JSON.stringify(posts),
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout) as { score: number; is_krasnoarmeysk: boolean; parts: { penalty: number } }[];
}

test("python suite still passes", () => {
  const run = spawnSync("python3", [matchPy, "--tests"], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stdout + run.stderr);
});

test("typescript matches python on all 80 posts", () => {
  const py = pythonBatch(
    fixture.posts.map((post) => ({ text: post.text, assume_local_source: post.assume_local_source })),
  );
  assert.equal(py.length, 80);
  for (let i = 0; i < fixture.posts.length; i++) {
    const post = fixture.posts[i]!;
    const ts = classify(post.text, { assume_local_source: post.assume_local_source });
    assert.equal(ts.score, py[i]!.score, post.url);
    assert.equal(ts.is_krasnoarmeysk, py[i]!.is_krasnoarmeysk, post.url);
    assert.equal(ts.parts.penalty, py[i]!.parts.penalty, post.url);
  }
});

test("80-post fixture: 39 passed before the fixes, 44 after", () => {
  assert.equal(fixture.posts_total, 80);
  assert.equal(fixture.posts_passed_geocoder, 39);
  let passed = 0;
  for (const post of fixture.posts) {
    const ts = classify(post.text, { assume_local_source: post.assume_local_source });
    const expected = post.url ? AFTER[post.url] : undefined;
    if (expected) {
      assert.equal(ts.score, expected.score, post.url);
      assert.equal(ts.is_krasnoarmeysk, expected.is_krasnoarmeysk, post.url);
    } else {
      assert.equal(ts.score, post.score, post.url);
      assert.equal(ts.is_krasnoarmeysk, post.is_krasnoarmeysk, post.url);
    }
    if (ts.is_krasnoarmeysk) passed += 1;
  }
  assert.equal(passed, 44);
});

test("libraries, the Corpus gym, and a kindergarten that other towns also have", () => {
  const library = classify("Мастер-класс в центральной библиотеке города Красноармейск");
  assert.equal(library.is_krasnoarmeysk, true);
  assert.ok(library.matches.some((match) => match.entity === "центральная библиотека города красноармейск"));

  const bareLibrary = classify("Мероприятия Центральной библиотеки на этой неделе, расписание на стенде");
  assert.equal(bareLibrary.is_krasnoarmeysk, false);

  const pushkinoGarden = classify("В Пушкино в детском саду Солнышко прошёл утренник для родителей и малышей");
  assert.equal(pushkinoGarden.is_krasnoarmeysk, false);

  const localGarden = classify("В Красноармейске в детском саду Солнышко прошёл утренник для родителей");
  assert.equal(localGarden.is_krasnoarmeysk, true);

  const corpus = classify("В спорткомплексе Корпус открыли детский бассейн и записали первую группу");
  assert.equal(corpus.is_krasnoarmeysk, true);

  const dyussh = classify("ДЮСШ объявила набор на футбол, тренировки по будням вечером");
  assert.equal(dyussh.is_krasnoarmeysk, false);
  const dyusshCity = classify("ДЮСШ Красноармейска объявила набор на футбол, тренировки по будням");
  assert.equal(dyusshCity.is_krasnoarmeysk, true);
});

test("bare Испытателей, possessive свой, and bare Красноармейск", () => {
  const address = classify(
    "Коммунальщики несколько месяцев не могут устранить прорыв водопровода на Испытателей, 19. Вода течёт по всему проезду.",
  );
  assert.equal(address.is_krasnoarmeysk, true);
  assert.equal(address.score, 3);
  assert.ok(address.matches.some((match) => match.entity === "проспект испытателей" && match.weight === 3));

  const forest = classify("В лесопарке «Банный лес» зажглась ёлка, дети пришли со своими родителями");
  assert.equal(forest.is_krasnoarmeysk, true);
  assert.equal(forest.parts.penalty, 0);

  const bonsai = classify("Кафе «Бонсай» ищет официанта в свою дружную команду, оплата своевременная и график удобный");
  assert.equal(bonsai.is_krasnoarmeysk, false);
  assert.equal(bonsai.parts.penalty, 0);
  assert.equal(bonsai.score, 0);

  const svo = classify("Контракт на СВО: присоединяйся, подробности в военкомате города Пушкино у площади");
  assert.equal(svo.is_krasnoarmeysk, false);
  assert.ok(svo.parts.penalty >= 2);

  const dnr = classify("Волонтёры из Красноармейска Московской области отправили помощь в ДНР");
  assert.equal(dnr.is_krasnoarmeysk, true);
  assert.ok(dnr.matches.some((match) => match.entity === "днр" && match.weight < 0));

  const bare = classify("Красноармейск");
  assert.equal(bare.is_krasnoarmeysk, false);
  assert.equal(bare.score, 2);
  const local = classify("Красноармейск", { assume_local_source: true });
  assert.equal(local.is_krasnoarmeysk, true);
  assert.equal(local.score, 3);
});

test("scope: bare city name on a district feed, not on a regional one", async () => {
  const { acceptForScope } = await import("./match.ts");
  const stories = [
    "Медики Москвы и Подмосковья устроили аналог «Песни года» в Красноармейске",
    "Снег убирают наперегонки с автомобилистами на парковках Красноармейска",
    "Производитель бытовой химии из Красноармейска заявил о себе на всю страну",
    "В Красноармейске лестницы чистят вручную и обрабатывают от гололеда",
  ];
  for (const story of stories) {
    assert.equal(acceptForScope(story, "region"), false, story);
    assert.equal(acceptForScope(story, "federal"), false, story);
    assert.equal(acceptForScope(story, "district"), true, story);
    assert.equal(acceptForScope(story, "city"), true, story);
  }
  const elsewhere = [
    "Пушилин: из Константиновки и Красноармейска вывезли более 4,8 тыс жителей",
    "Бои в Покровске продолжаются, Красноармейск ДНР",
    "В Красноармейске Саратовской области открыли новый цех на окраине города",
    "На Красноармейской улице в Мытищах открыли магазин бытовой химии",
    "Красноармейская улица, дом 5, Красноармейский район",
    "Контракт на СВО: присоединяйся, подробности в военкомате города Пушкино",
  ];
  for (const story of elsewhere) {
    assert.equal(acceptForScope(story, "city"), false, story);
    assert.equal(acceptForScope(story, "district"), false, story);
    assert.equal(acceptForScope(story, "region"), false, story);
  }
  const highway = "В ДТП со школьным автобусом на Красноармейском шоссе никто не пострадал";
  assert.equal(acceptForScope(highway, "city"), true);
  assert.equal(acceptForScope(highway, "district"), false);
  assert.equal(acceptForScope(highway, "region"), false);
  const volunteers = "Волонтёры из Красноармейска Московской области отправили помощь в ДНР";
  assert.equal(acceptForScope(volunteers, "region"), true);
  assert.equal(acceptForScope(volunteers, "district"), true);
  const yard = "Завтра во дворе зажгут ёлку, приходите с детьми к семи вечера.";
  assert.equal(acceptForScope(yard, "city"), true);
  assert.equal(acceptForScope(yard, "district"), false);
  assert.equal(acceptForScope("Турнир по дзюдо прошёл в Пушкино, призы разыграли спортсмены округа", "city"), false);
});
