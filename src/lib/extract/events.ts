import { venuePlaces } from "./places.ts";
import { findClock, findDates, isMetaLine } from "./when.ts";

export type AfishaEvent = {
  title: string;
  date: string;
  time: string | null;
  place: string | null;
  age: string | null;
  price: string | null;
};

const CUE =
  /приглаша|состоится|премьер|билет|сеанс|мастер-класс|концерт|спектакл|выставк|кинозал|афиш|вход\s+свободн/i;
const PAST =
  /состоял(?:ся|ась|ось|ись)|прошл[аои]|открыл(?:ся|ась|ось)|стал[аи]?\s+лауреат|уже\s+прошел|порадовали\s+зрител/i;
const INVITE = /приглаша|состоится|премьер|билет|сеанс|мастер-класс|вход\s+свободн|афиш/i;

function cleanTitle(text: string, place: string | null): string {
  const quotes = [...text.matchAll(/[«"]([^»"]{2,80})[»"]/g)].map(
    (match) => match[1]?.trim() ?? "",
  );
  const quoted = quotes.find(
    (quote) => quote && !place?.toLowerCase().includes(quote.toLowerCase()),
  );
  if (quoted) return quoted.replace(/^[^\p{L}\d]+/u, "");
  const caps = text.match(/(?<![\p{L}])([А-ЯЁ]{2,}(?:[ \t]+[А-ЯЁ]{1,}){1,6})(?![\p{L}])/u);
  if (caps?.[1] && caps[1].length >= 8 && caps[1].length <= 60 && /[А-ЯЁ]{4,}/.test(caps[1]))
    return caps[1];
  const alone = text.match(/(?:^|\n)\s*([А-ЯЁ]{5,})(?=\s*(?:\(|$))/m);
  if (alone?.[1]) return alone[1];
  const line = text
    .split("\n")
    .map((part) => part.replace(/^[^\p{L}\d«"]+/u, "").trim())
    .find((part) => part.length > 2 && !/^сегодня[!.\s]*$/i.test(part));
  const flat = (line ?? "Событие").replace(/\s+/g, " ");
  return flat.length > 120 ? `${flat.slice(0, 117)}…` : flat;
}

function ageOf(text: string): string | null {
  const match = text.match(/(?<!\d)(\d{1,2})\s*\+(?!\d)/);
  if (!match) return null;
  const years = Number(match[1]);
  if (years > 21) return null;
  return `${years}+`;
}

function priceOf(text: string): string | null {
  if (/вход\s+свободн/i.test(text)) return "вход свободный";
  const labeled = text.match(/цен[аы]\s*:\s*([0-9][0-9\s–\-./]{1,40})/i);
  if (labeled?.[1]) return labeled[1].trim().replace(/\s+/g, "");
  const rub = text.match(/(\d{2,5})\s*(?:руб(?:лей|ля|\.)?|₽)/i);
  if (rub?.[1]) return `${rub[1]} руб.`;
  if (/бесплатн/i.test(text) && !/реклама/i.test(text)) return "бесплатно";
  return null;
}

function onOrAfter(date: string, postedAt: string): boolean {
  const posted = new Date(postedAt);
  if (Number.isNaN(posted.getTime())) return true;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Moscow",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(posted);
  return date >= parts;
}

export function extractAfisha(text: string, postedAt: string): AfishaEvent[] {
  if (!CUE.test(text)) return [];
  if (PAST.test(text) && !INVITE.test(text)) return [];
  const hits = findDates(text, postedAt, { skipMeta: true }).filter(
    (hit) => onOrAfter(hit.date, postedAt) && !isMetaLine(lineOf(text, hit.index)),
  );
  if (!hits.length) return [];
  const venues = venuePlaces(text);
  const place = venues[0]?.label ?? null;
  const title = cleanTitle(text, place);
  const age = ageOf(text);
  const price = priceOf(text);
  const events: AfishaEvent[] = [];
  const seen = new Set<string>();
  for (const hit of hits) {
    const window = text.slice(hit.index, hit.end + 48);
    const time = findClock(window);
    const key = `${hit.date}\u0000${time ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    events.push({ title, date: hit.date, time, place, age, price });
  }
  const dated = new Set(events.filter((event) => event.time).map((event) => event.date));
  return events.filter((event) => event.time || !dated.has(event.date));
}

function lineOf(text: string, index: number): string {
  const start = text.lastIndexOf("\n", index - 1) + 1;
  const end = text.indexOf("\n", index);
  return text.slice(start, end < 0 ? text.length : end);
}
