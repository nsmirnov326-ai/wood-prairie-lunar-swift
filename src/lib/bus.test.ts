import assert from "node:assert/strict";
import test from "node:test";
import { nextBus, routeEnds, type BusRoute } from "./bus.ts";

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
