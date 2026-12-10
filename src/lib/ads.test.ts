import assert from "node:assert/strict";
import test from "node:test";
import { isCommercialAd, isHiddenPromo, stripPromoTails } from "./ads.ts";

const VIDENTEL =
  "Стоматологическая клиника VIDENTEL приглашает на работу ассистента стоматолога. График работы обсуждается, оформление по ТК.";

test("vacancies and shop promos are ads, city news is not", () => {
  assert.equal(isCommercialAd(VIDENTEL), true);
  assert.equal(
    isCommercialAd("На Чкалова починили фонарь. Жители Красноармейска просили об этом всю осень."),
    false,
  );
  assert.equal(isCommercialAd("В сквере прошла акция памяти, горожане возложили цветы."), false);
  const news =
    "Во дворе на Чкалова починили фонарь у арки. Жители просили об этом всю осень.\n\nПодписывайтесь на наш канал. Наш бот: @krasno_bot";
  assert.equal(stripPromoTails(news).includes("фонарь"), true);
  assert.equal(stripPromoTails(news).includes("бот"), false);
  assert.equal(isHiddenPromo("Наш бот: @krasno_bot. Подписывайтесь на канал и участвуйте в розыгрыше."), true);
  assert.equal(isHiddenPromo(news), false);
});
