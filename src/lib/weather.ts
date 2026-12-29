// Open-Meteo cached weather loader for city masthead badge
export type WeatherKind = "clear" | "partly" | "cloudy" | "fog" | "rain" | "snow" | "storm";

export type WeatherView = {
  ok: true;
  temp: string;
  label: string;
  kind: WeatherKind;
  tip: string;
  min: string | null;
  max: string | null;
  updatedAt: string;
};

type CacheEntry = {
  value: WeatherView;
  expiresAt: number;
};

const CACHE_TTL_MS = 30 * 60 * 1000;
const DEFAULT_LAT = "56.1167";
const DEFAULT_LON = "38.1333";
const DEFAULT_TZ = "Europe/Moscow";

let cache: CacheEntry | null = null;

export function formatTemp(value: number): string {
  const rounded = Math.round(value);
  if (rounded === 0) return "0°";
  return rounded > 0 ? `+${rounded}°` : `−${Math.abs(rounded)}°`;
}

export function weatherKind(code: number): WeatherKind {
  if (code === 0) return "clear";
  if (code === 1 || code === 2) return "partly";
  if (code === 3) return "cloudy";
  if (code === 45 || code === 48) return "fog";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95) return "storm";
  return "cloudy";
}

export function weatherLabel(code: number): string {
  if (code === 0) return "Ясно";
  if (code === 1 || code === 2) return "Облачно";
  if (code === 3) return "Пасмурно";
  if (code === 45 || code === 48) return "Туман";
  if (code >= 51 && code <= 57) return "Морось";
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return "Дождь";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "Снег";
  if (code >= 95) return "Гроза";
  return "Погода";
}

export function clothingTip(feelsLike: number, kind: WeatherKind, windMs: number): string {
  if (feelsLike <= -15) return "Тёплый пуховик, шарф и варежки";
  if (feelsLike <= -5) return "Зимнее пальто или пуховик, шапка и перчатки";
  if (kind === "snow" && feelsLike <= 2) return "Тёплое пальто и шапка, под ногами скользко";
  if (kind === "rain" || kind === "storm") {
    return feelsLike <= 8 ? "Пальто, зонт и непромокаемая обувь" : "Захватите зонт и удобную обувь";
  }
  if (feelsLike <= 2) return "Тёплое пальто и шапка, на улице промозгло";
  if (windMs >= 8 && feelsLike <= 16) return "Ветрено, лучше с капюшоном";
  if (feelsLike <= 11) return "Демисезонное пальто";
  if (feelsLike <= 18) return "Ветровка или толстовка, к вечеру прохладнее";
  if (feelsLike <= 24) return "Хватит лёгкой одежды";
  return "Жарко — лёгкая одежда и вода с собой";
}

function readCoords(): { lat: string; lon: string; tz: string } {
  const lat = process.env["WEATHER_LAT"]?.trim() || DEFAULT_LAT;
  const lon = process.env["WEATHER_LON"]?.trim() || DEFAULT_LON;
  const tz = process.env["WEATHER_TZ"]?.trim() || DEFAULT_TZ;
  return { lat, lon, tz };
}

export function resetWeatherCache(): void {
  cache = null;
}

export async function loadCityWeather(
  now = Date.now(),
  fetchImpl: typeof fetch = fetch,
): Promise<WeatherView | null> {
  if (cache && now < cache.expiresAt) return cache.value;
  const { lat, lon, tz } = readCoords();
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}` +
    `&longitude=${encodeURIComponent(lon)}` +
    `&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m` +
    `&daily=temperature_2m_max,temperature_2m_min` +
    `&wind_speed_unit=ms&timezone=${encodeURIComponent(tz)}&forecast_days=1`;
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return cache?.value ?? null;
    const data = (await res.json()) as {
      current?: {
        temperature_2m?: number;
        apparent_temperature?: number;
        weather_code?: number;
        wind_speed_10m?: number;
      };
      daily?: { temperature_2m_max?: number[]; temperature_2m_min?: number[] };
    };
    const currentTemp = data.current?.temperature_2m;
    const code = data.current?.weather_code;
    if (typeof currentTemp !== "number" || !Number.isFinite(currentTemp)) {
      return cache?.value ?? null;
    }
    const feelsLike =
      typeof data.current?.apparent_temperature === "number" && Number.isFinite(data.current.apparent_temperature)
        ? data.current.apparent_temperature
        : currentTemp;
    const windMs =
      typeof data.current?.wind_speed_10m === "number" && Number.isFinite(data.current.wind_speed_10m)
        ? data.current.wind_speed_10m
        : 0;
    const kind = typeof code === "number" ? weatherKind(code) : "cloudy";
    const maxVal = data.daily?.temperature_2m_max?.[0];
    const minVal = data.daily?.temperature_2m_min?.[0];
    const value: WeatherView = {
      ok: true,
      temp: formatTemp(currentTemp),
      label: typeof code === "number" ? weatherLabel(code) : "Погода",
      kind,
      tip: clothingTip(feelsLike, kind, windMs),
      min: typeof minVal === "number" && Number.isFinite(minVal) ? formatTemp(minVal) : null,
      max: typeof maxVal === "number" && Number.isFinite(maxVal) ? formatTemp(maxVal) : null,
      updatedAt: new Date(now).toISOString(),
    };
    cache = { value, expiresAt: now + CACHE_TTL_MS };
    return value;
  } catch {
    return cache?.value ?? null;
  }
}
