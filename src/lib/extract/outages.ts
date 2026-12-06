import { streetPlaces } from "./places.ts";
import { findDates, findTimeRange, type TimeRange } from "./when.ts";

export type OutageType = "water" | "power" | "heat" | "gas" | "road";

export type Outage = {
  type: OutageType;
  dates: string[];
  timeFrom: string | null;
  timeTo: string | null;
  places: string[];
  title: string;
};

const L = String.raw`\p{L}`;
const NOT_L = String.raw`(?<![\p{L}\p{N}])`;
const END_L = String.raw`(?![\p{L}\p{N}])`;

const TYPES: { type: OutageType; re: RegExp }[] = [
  {
    type: "power",
    re: new RegExp(
      `электроснабжен|отключен${L}*\\s+электричеств|обесточ|без\\s+света|свет[ае]\\s+не\\s+будет|не\\s+будет\\s+света`,
      "iu",
    ),
  },
  {
    type: "heat",
    re: new RegExp(
      `теплоснабжен|подач${L}*\\s+цо${END_L}|приостановлен${L}*.{0,40}${NOT_L}цо${END_L}|отоплени${L}*.{0,80}занижен|падени${L}*\\s+давлени${L}*.{0,40}теплов`,
      "iu",
    ),
  },
  {
    type: "water",
    re: new RegExp(
      `приостановлен${L}*\\s+подач${L}*(?:\\s+${L}+){0,3}\\s+(?:хвс|гвс|холодн${L}*\\s+вод|горяч${L}*\\s+вод|вод)|(?:отсутству${L}*|не\\s+будет|отключен${L}*)\\s+(?:подач${L}*\\s+)?(?:холодн${L}*\\s+вод|горяч${L}*\\s+вод|вод[аыуе]|хвс|гвс)|подач[аи](?:\\s+${L}+){0,3}\\s+(?:хвс|гвс|холодн${L}*\\s+вод|горяч${L}*\\s+вод)|горяч${L}*\\s+вод${L}*.{0,60}занижен`,
      "iu",
    ),
  },
  {
    type: "gas",
    re: new RegExp(
      `отключен${L}*\\s+газ(?!пром)|газоснабжен|подач${L}+\\s+газа${END_L}|не\\s+будет\\s+газа${END_L}`,
      "iu",
    ),
  },
  {
    type: "road",
    re: new RegExp(`перекры${L}*|проезд\\s+закры|движени${L}*[\\s\\S]{0,24}закрыт`, "iu"),
  },
];

function typesIn(text: string): OutageType[] {
  return TYPES.filter((rule) => rule.re.test(text)).map((rule) => rule.type);
}

function heading(text: string): string {
  const line = text
    .split("\n")
    .map((part) => part.trim())
    .find((part) => part.length > 0);
  if (!line) return "Отключение";
  const flat = line.replace(/\s+/g, " ");
  return flat.length > 140 ? `${flat.slice(0, 137)}…` : flat;
}

function uniqueDates(text: string, postedAt: string): string[] {
  return [...new Set(findDates(text, postedAt).map((hit) => hit.date))];
}

type Slot = { text: string; dates: string[]; time: TimeRange; places: string[] };

function blocksOf(text: string, postedAt: string): Slot[] {
  const re =
    /(\d{1,2}[./]\d{1,2}[./]\d{2,4})\s*\((\d{1,2})[:.](\d{2})\s*[-–—]\s*(\d{1,2})[:.](\d{2})\)\s*([^\n]+)/g;
  const slots: Slot[] = [];
  for (const match of text.matchAll(re)) {
    const chunk = match[0] ?? "";
    const dates = uniqueDates(match[1] ?? "", postedAt);
    const fromH = Number(match[2]);
    const fromM = Number(match[3]);
    const toH = Number(match[4]);
    const toM = Number(match[5]);
    if (fromH > 23 || toH > 23 || fromM > 59 || toM > 59) continue;
    slots.push({
      text: chunk,
      dates,
      time: {
        from: `${String(fromH).padStart(2, "0")}:${String(fromM).padStart(2, "0")}`,
        to: `${String(toH).padStart(2, "0")}:${String(toM).padStart(2, "0")}`,
      },
      places: streetPlaces(match[6] ?? ""),
    });
  }
  return slots.length >= 2 ? slots.slice(0, 8) : [];
}

export function extractOutages(text: string, postedAt: string): Outage[] {
  const types = typesIn(text);
  if (!types.length) return [];
  const title = heading(text);
  const slots = blocksOf(text, postedAt);
  if (slots.length) {
    const out: Outage[] = [];
    for (const type of types) {
      for (const slot of slots) {
        out.push({
          type,
          dates: slot.dates,
          timeFrom: slot.time.from,
          timeTo: slot.time.to,
          places: slot.places,
          title,
        });
      }
    }
    return out;
  }
  const time = findTimeRange(text);
  const dates = uniqueDates(text, postedAt);
  const places = streetPlaces(text);
  return types.map((type) => ({
    type,
    dates,
    timeFrom: time.from,
    timeTo: time.to,
    places,
    title,
  }));
}
