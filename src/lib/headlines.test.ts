import assert from "node:assert/strict";
import test from "node:test";
import { normalizeHeadline, polishBody, stripLinks } from "./headlines.ts";

test("headlines lose caps, links and trailing noise", () => {
  assert.equal(normalizeHeadline("КОНЦЕРТ В ДК!"), "Концерт в ДК");
  assert.equal(normalizeHeadline("ЖКХ ОТКЛЮЧИТ ВОДУ."), "ЖКХ отключит воду");
  assert.equal(stripLinks("Новость https://t.me/kraftyou/1 и @kraft"), "Новость и");
  assert.equal(normalizeHeadline("СМОТРИ [тут](https://t.me/x)"), "Смотри тут");
});

test("bot lines become social wording and a copied lead is dropped", () => {
  const body = polishBody(
    "Во дворе тихо. В боте опубликовали жалобу. Порция воскресного настроения из бота. Предлагайте свои идеи в комментариях.",
    "Во дворе тихо.",
  );
  assert.equal(body.includes("бот"), false);
  assert.match(body, /социальных сетях/);
  assert.equal(body.includes("Порция"), false);
  assert.equal(body.includes("комментариях"), false);
  assert.equal(body.startsWith("Во дворе тихо"), false);
});

test("polishBody preserves paragraphs and bulleted lists with line breaks", () => {
  const input = [
    "Во дворе пройдёт праздник.",
    "",
    "В программе запланированы:",
    "- концерт детского хора;",
    "- выставка рисунков;",
    "3. чаепитие для жителей.",
  ].join("\n");
  const out = polishBody(input, "Во дворе пройдёт праздник.");
  assert.equal(
    out,
    "В программе запланированы:\n• концерт детского хора;\n• выставка рисунков;\n3. чаепитие для жителей.",
  );
});
