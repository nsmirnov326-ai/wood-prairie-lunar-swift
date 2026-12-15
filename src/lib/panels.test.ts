import assert from "node:assert/strict";
import test from "node:test";
import { activePanels, panelMatch } from "./panels.ts";

const now = Date.parse("2026-12-15T12:00:00Z");

test("panels keep only their subjects and drop them after a day", () => {
  assert.equal(panelMatch("water", "Авария на котельной, нет горячей воды на Чкалова"), true);
  assert.equal(panelMatch("power", "Отключение света на Испытателей с 9:00"), true);
  assert.equal(panelMatch("road", "ДТП у Московских ворот, проезд перекрыт"), true);
  assert.equal(panelMatch("road", "Гололёд на тротуаре у остановки"), false);
  assert.equal(panelMatch("road", "Новогодняя сказка у ёлки"), false);
  const items = [
    { id: "old", at: "2026-12-13T12:00:00Z", title: "Нет воды", text: "нет воды", url: "/a" },
    { id: "new", at: "2026-12-15T08:00:00Z", title: "Вода", text: "отключение воды, ул. Чкалова, 9:00", url: "/b" },
  ];
  assert.equal(activePanels(items, now).water.length, 1);
  assert.equal(activePanels(items, now).water[0]?.id, "new");
});
