import assert from "node:assert/strict";
import test from "node:test";
import { isCommercialAd } from "./ads.ts";

const VIDENTEL =
  "Стоматологическая клиника VIDENTEL приглашает на работу ассистента стоматолога. График работы обсуждается, оформление по ТК.";

test("vacancies and shop promos are ads, city news is not", () => {
  assert.equal(isCommercialAd(VIDENTEL), true);
  assert.equal(
    isCommercialAd("На Чкалова починили фонарь. Жители Красноармейска просили об этом всю осень."),
    false,
  );
  assert.equal(isCommercialAd("В сквере прошла акция памяти, горожане возложили цветы."), false);
});
