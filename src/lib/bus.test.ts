import assert from "node:assert/strict";
import test from "node:test";
import { groupDepartures, intervalLine, nextBus, routeEnds, stopsWord, timesFor, type BusRoute } from "./bus.ts";
import { DEFAULT_ROUTES, mergeRoutes } from "./bus-defaults.ts";

const route: BusRoute = {
  id: "21",
  number: "21",
  name: "Центр",
  forward: [{ name: "Вокзал" }, { name: "Рынок" }],
  back: [],
  weekday: ["08:10", "18:40"],
  weekend: [],
};

test("route tiles use real stop names and do not invent a time", () => {
  assert.equal(routeEnds(route), "Вокзал → Рынок");
  const morning = Date.parse("2026-12-16T05:00:00Z");
  assert.equal(nextBus(route.weekday, morning)?.time, "08:10");
  assert.equal(nextBus([], morning), null);
});

test("default routes stay until the desk saves the same number", () => {
  assert.equal(DEFAULT_ROUTES.length, 4);
  assert.equal(DEFAULT_ROUTES.find((item) => item.id === "317")?.forward.length, 34);
  assert.equal(DEFAULT_ROUTES.find((item) => item.id === "21")?.back[0]?.name, "Автостанция Пушкино");
  const merged = mergeRoutes([{ ...route, id: "21", number: "21", name: "Своё" }]);
  assert.equal(merged.find((item) => item.id === "21")?.name, "Своё");
  assert.equal(merged.length, 4);
  const back = DEFAULT_ROUTES.find((item) => item.id === "21")!;
  assert.equal(timesFor(back, true, false)[0], "06:42");
  assert.equal(groupDepartures(["06:42", "06:54", "07:06"])[0]?.minutes.join(","), "42,54");
  assert.equal(stopsWord(34), "34 остановки");
  assert.match(intervalLine(DEFAULT_ROUTES.find((item) => item.id === "21")!), /Будни:/);
  assert.equal(intervalLine(DEFAULT_ROUTES.find((item) => item.id === "43")!), "~50–60 мин (по расписанию)");
  assert.equal(intervalLine({ ...route, intervalWeekday: "—", intervalWeekend: "—" }), "—");
});
