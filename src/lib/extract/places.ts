/**
 * Улицы и площадки из справочника геокодера.
 * Улицы берём из classify() (стемы совпадают).
 * «Дворца культуры», «ДК им. В. И. Ленина» стеммер справочника не склеивает,
 * поэтому для объектов есть отдельный мягкий поиск по тем же именам и вариантам.
 */
import dictionaryJson from "../../../tools/geocoder/geocoder.json" with { type: "json" };
import { classify } from "../geo/match.ts";

type DictItem = {
  name: string;
  variants?: string[];
  weight?: number;
  kind?: string;
  address?: string;
  bare_weights?: Record<string, number>;
};

type Dictionary = {
  objects: DictItem[];
};

const dictionary = dictionaryJson as Dictionary;

const GENERIC = new Set([
  "улица",
  "проспект",
  "переулок",
  "проезд",
  "тупик",
  "шоссе",
  "площадь",
  "бульвар",
  "набережная",
  "микрорайон",
  "поселок",
  "дом",
]);

const VENUE_KINDS = new Set(["culture", "park", "youth", "landmark"]);

const VENUE_LABEL: Record<string, string> = {
  "городской дворец культуры гдк дк им строгалина": "ГДК",
  "дом культуры имени ленина": "ДК им. Ленина",
  "лесопарк банный лес": "лесопарк «Банный лес»",
  "красноармейская картинная галерея": "картинная галерея",
  "молодежный центр точка притяжения": "молодёжный центр «Точка притяжения»",
  "московские ворота вознесенской мануфактуры": "Московские ворота",
};

const MONTH_AFTER =
  /^(?:д\.?\s*)?(?:№\s*)?\d{1,2}\s+(?:январ|феврал|март|апрел|ма[яй]|июн|июл|август|сентябр|октябр|ноябр|декабр)/i;

function cap(word: string): string {
  return word.replace(/^(\p{L})/u, (letter) => letter.toUpperCase());
}

function titleCase(name: string): string {
  return name
    .split(" ")
    .map((word, index) => (GENERIC.has(word) && index > 0 ? word : cap(word)))
    .join(" ");
}

function needleOf(entity: string): string {
  const words = entity.split(" ").filter((word) => !GENERIC.has(word) && word.length >= 4);
  return words.join(" ");
}

function housesNear(text: string, needle: string): string[] {
  if (!needle) return [];
  const norm = text.toLowerCase().replace(/ё/g, "е");
  const look = needle.toLowerCase().replace(/ё/g, "е");
  const found: string[] = [];
  let from = 0;
  while (from < norm.length) {
    const at = norm.indexOf(look, from);
    if (at < 0) break;
    const tail = text.slice(at + look.length, at + look.length + 80);
    if (/^\s*[(«"]?\s*вся\s+улиц/i.test(tail)) found.push("вся улица");
    const addressTail = tail.replace(/^\s*[,.]?\s*/, "");
    if (!MONTH_AFTER.test(addressTail) && /^\s*[,.]?\s*(?:д\b|д\.|№|\d)/i.test(tail)) {
      const list = tail.match(
        /^\s*[,.]?\s*(?:д\.?\s*)?(?:№\s*)?(\d{1,3}\s*[а-яa-z]?(?:\s*[,;]\s*\d{1,3}\s*[а-яa-z]?){0,11})/i,
      );
      if (list?.[1]) {
        for (const part of list[1].split(/[,;]/)) {
          const house = part.trim();
          if (!/^\d{1,3}[а-яa-z]?$/i.test(house) || /^20\d\d$/.test(house)) continue;
          const bare = house.replace(/[а-яa-z]+$/i, "");
          if (new RegExp(`(?:^|\\D)${bare}\\s*\\.\\s*\\d`).test(tail)) continue;
          found.push(house);
        }
      }
    }
    const before = text.slice(Math.max(0, at - 18), at);
    const pre = before.match(/№\s*(\d{1,3}[а-яa-z]?)\s*$/i);
    if (pre?.[1]) found.push(pre[1]);
    from = at + look.length;
  }
  return [...new Set(found)];
}

function formatPlace(label: string, houses: string[]): string {
  const nums = houses.filter((house) => house !== "вся улица");
  const whole = houses.includes("вся улица");
  if (!nums.length) return whole ? `${label} (вся улица)` : label;
  const line = `${label}, д. ${nums.join(", ")}`;
  return whole ? `${line} (вся улица)` : line;
}

export function streetPlaces(text: string): string[] {
  const result = classify(text, { assume_local_source: false });
  const seen = new Set<string>();
  const places: string[] = [];
  for (const hit of result.matches) {
    const neighborhood = /микрорайон|поселок/.test(hit.entity);
    if (hit.category !== "streets" && hit.category !== "districts" && !neighborhood) continue;
    if (seen.has(hit.entity)) continue;
    seen.add(hit.entity);
    const houses = housesNear(text, needleOf(hit.entity));
    places.push(formatPlace(titleCase(hit.entity), houses));
  }
  return places;
}

const BOUNDARY = String.raw`(?<![\p{L}\p{N}])`;

function wordPattern(word: string): string {
  const clean = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (word.length <= 3) return `${BOUNDARY}${clean}\\.?`;
  const prefix = word.slice(0, Math.max(4, word.length - 2)).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return `${BOUNDARY}${prefix}\\p{L}{0,4}`;
}

const GAP = String.raw`(?:\s+[а-яё]\.?){0,3}\s+`;

function looseIncludes(text: string, phrase: string): boolean {
  const words = phrase.toLowerCase().replace(/ё/g, "е").split(/\s+/).filter(Boolean);
  if (!words.length) return false;
  const windows: string[][] = [words];
  for (let i = 0; i < words.length - 1; i++) {
    const pair = words.slice(i, i + 2);
    if (pair.every((word) => word.length >= 5)) windows.push(pair);
  }
  const hay = text.toLowerCase().replace(/ё/g, "е");
  return windows.some((window) => {
    const body = window.map(wordPattern).join(GAP);
    return new RegExp(body, "iu").test(hay);
  });
}

export type VenueHit = { entity: string; label: string };

export function venuePlaces(text: string): VenueHit[] {
  const found = new Map<string, VenueHit>();
  const geo = classify(text, { assume_local_source: false });
  for (const hit of geo.matches) {
    if (hit.category !== "objects") continue;
    const item = dictionary.objects.find((object) => object.name === hit.entity);
    if (!item || (item.weight ?? 0) <= 0) continue;
    if (item.kind && !VENUE_KINDS.has(item.kind)) continue;
    found.set(item.name, { entity: item.name, label: labelOf(item) });
  }
  for (const item of dictionary.objects) {
    if ((item.weight ?? 0) <= 0 || !item.kind || !VENUE_KINDS.has(item.kind)) continue;
    if (found.has(item.name)) continue;
    const bare = Object.entries(item.bare_weights ?? {})
      .filter(([, weight]) => weight > 0)
      .map(([form]) => form);
    const phrases = [item.name, ...(item.variants ?? []), ...bare];
    if (phrases.some((phrase) => looseIncludes(text, phrase))) {
      found.set(item.name, { entity: item.name, label: labelOf(item) });
    }
  }
  return [...found.values()];
}

function labelOf(item: DictItem): string {
  const label = VENUE_LABEL[item.name] ?? titleCase(item.name);
  if (item.address && !label.includes(item.address)) return `${label}, ${item.address}`;
  return label;
}
