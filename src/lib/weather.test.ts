import test from "node:test";
import assert from "node:assert/strict";
import { formatTemp, loadCityWeather, resetWeatherCache, weatherLabel } from "./weather.ts";

test("formatTemp and weatherLabel format Russian values cleanly", () => {
  assert.equal(formatTemp(-3.4), "−3°");
  assert.equal(formatTemp(0.2), "0°");
  assert.equal(formatTemp(12.6), "+13°");
  assert.equal(weatherLabel(0), "Ясно");
  assert.equal(weatherLabel(73), "Снег");
  assert.equal(weatherLabel(61), "Дождь");
});

test("loadCityWeather caches Open-Meteo response for 30 minutes", async () => {
  resetWeatherCache();
  let calls = 0;
  const mockFetch = (async () => {
    calls += 1;
    return Response.json({
      current: { temperature_2m: -4.2, weather_code: 71 },
      daily: { temperature_2m_max: [-2.1], temperature_2m_min: [-7.8] },
    });
  }) as unknown as typeof fetch;

  const t0 = 1_700_000_000_000;
  const first = await loadCityWeather(t0, mockFetch);
  const second = await loadCityWeather(t0 + 10 * 60 * 1000, mockFetch);
  assert.equal(calls, 1);
  assert.equal(first?.temp, "−4°");
  assert.equal(first?.label, "Снег");
  assert.equal(second?.min, "−8°");
  assert.equal(second?.max, "−2°");
});
