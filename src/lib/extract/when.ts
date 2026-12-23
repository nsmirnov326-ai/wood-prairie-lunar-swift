/** Даты и часы в русских объявлениях, относительно даты поста (московский календарь). */

const MONTHS: Record<string, number> = {
  января: 1,
  февраля: 2,
  марта: 3,
  апреля: 4,
  мая: 5,
  июня: 6,
  июля: 7,
  августа: 8,
  сентября: 9,
  октября: 10,
  ноября: 11,
  декабря: 12,
};

const WEEKDAYS: Record<string, number> = {
  воскресенье: 0,
  понедельник: 1,
  вторник: 2,
  среду: 3,
  среда: 3,
  четверг: 4,
  пятницу: 5,
  пятница: 5,
  субботу: 6,
  суббота: 6,
};

export type Ymd = { y: number; m: number; d: number; weekday: number };

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function moscowYmd(iso: string): Ymd | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Moscow",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  }).formatToParts(date);
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  const weekday = WEEKDAY_SHORT.indexOf(pick("weekday"));
  return {
    y: Number(pick("year")),
    m: Number(pick("month")),
    d: Number(pick("day")),
    weekday: weekday < 0 ? 0 : weekday,
  };
}

export function ymdString(y: number, m: number, d: number): string {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toISOString().slice(0, 10);
}

export function addDays(base: Ymd, days: number): string {
  return ymdString(base.y, base.m, base.d + days);
}

function padTime(hour: number, minute: number): string | null {
  if (hour > 23 || minute > 59) return null;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export type TimeRange = { from: string | null; to: string | null };

/** «с 9:00 до 17:00», «с 10 до 14», «с 9 час. до окончания», «(10:30- 16:00)», «с 19.10 … до 02.00». */
export function findTimeRange(text: string): TimeRange {
  const paren = text.match(/\((\d{1,2})[:.](\d{2})\s*[-–—]\s*(\d{1,2})[:.](\d{2})\)/);
  if (paren) {
    return {
      from: padTime(Number(paren[1]), Number(paren[2])),
      to: padTime(Number(paren[3]), Number(paren[4])),
    };
  }
  const span = text.match(
    /с\s+(\d{1,2})(?:[:.](\d{2}))?(?:\s*час(?:\.|ов|а)?)?\s*(?:до|[-–—])\s+(\d{1,2})(?:[:.](\d{2}))?(?!\s*(?:январ|феврал|март|апрел|ма[яй]|июн|июл|август|сентябр|октябр|ноябр|декабр))/i,
  );
  if (span && !/по\s+\d/i.test(span[0])) {
    const from = padTime(Number(span[1]), span[2] ? Number(span[2]) : 0);
    const to = padTime(Number(span[3]), span[4] ? Number(span[4]) : 0);
    if (from && to && (span[2] || span[4] || Number(span[1]) <= 23)) return { from, to };
  }
  let from: string | null = null;
  const fromMatch = text.match(/с\s+(\d{1,2})(?:[:.](\d{2})|\s*час(?:\.|ов|а)?)/i);
  if (fromMatch) from = padTime(Number(fromMatch[1]), fromMatch[2] ? Number(fromMatch[2]) : 0);
  let to: string | null = null;
  const until = text.match(
    /(?:ориентировочно\s+)?до\s+(\d{1,2})[:.](\d{2})(?!\s*(?:январ|феврал|март|апрел|ма[яй]|июн|июл|август|сентябр|октябр|ноябр|декабр))/i,
  );
  if (until) to = padTime(Number(until[1]), Number(until[2]));
  return { from, to };
}

export function findClock(text: string): string | null {
  const match =
    text.match(/(?:в|к)\s+(\d{1,2})[:.](\d{2})(?!\d)/i) ??
    text.match(/\b(\d{1,2})[:.](\d{2})(?!\d)/);
  if (!match) return null;
  return padTime(Number(match[1]), Number(match[2]));
}

export type DateHit = { date: string; index: number; end: number };

function pushHit(hits: DateHit[], date: string, index: number, end: number) {
  if (hits.some((hit) => hit.date === date && Math.abs(hit.index - index) < 8)) return;
  hits.push({ date, index, end });
}

function yearFor(month: number, day: number, post: Ymd): string {
  let year = post.y;
  const candidate = Date.parse(`${ymdString(year, month, day)}T00:00:00Z`);
  const posted = Date.parse(`${ymdString(post.y, post.m, post.d)}T00:00:00Z`);
  if (candidate < posted - 45 * 24 * 60 * 60 * 1000) year += 1;
  return ymdString(year, month, day);
}

function lineAround(text: string, index: number): string {
  const start = text.lastIndexOf("\n", index - 1) + 1;
  const end = text.indexOf("\n", index);
  return text.slice(start, end < 0 ? text.length : end);
}

/** Строка про продажу билетов — не дата самого события. */
export function isMetaLine(line: string): boolean {
  return /продаж\w*\s+билет|старт\s+продаж|билеты\s+в\s+кассе|в\s+кассе\s+гдк|запись\s+до|при[её]м\s+заявок\s+до|регистрац\w*\s+до/i.test(
    line,
  );
}

export function findDates(
  text: string,
  postedAt: string,
  options: { skipMeta?: boolean; relative?: boolean } = {},
): DateHit[] {
  const post = moscowYmd(postedAt);
  if (!post) return [];
  const hits: DateHit[] = [];
  const skip = (index: number) => options.skipMeta && isMetaLine(lineAround(text, index));

  for (const match of text.matchAll(
    /(\d{1,2})\s*[-–—]\s*(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?/g,
  )) {
    if (skip(match.index ?? 0)) continue;
    const day = Number(match[2]);
    const month = Number(match[3]);
    if (day < 1 || day > 31 || month < 1 || month > 12) continue;
    const index = match.index ?? 0;
    const explicit = match[4] ? Number(match[4]) : 0;
    const date = explicit
      ? ymdString(explicit < 100 ? explicit + 2000 : explicit, month, day)
      : yearFor(month, day, post);
    pushHit(hits, date, index, index + match[0].length);
  }

  for (const match of text.matchAll(/\b(\d{1,2})[./](\d{1,2})[./](\d{2,4})\s*г?\.?/g)) {
    if (skip(match.index ?? 0)) continue;
    const day = Number(match[1]);
    const month = Number(match[2]);
    let year = Number(match[3]);
    if (year < 100) year += 2000;
    if (day < 1 || day > 31 || month < 1 || month > 12 || year < 2020 || year > 2035) continue;
    const index = match.index ?? 0;
    pushHit(hits, ymdString(year, month, day), index, index + match[0].length);
  }

  const monthName = Object.keys(MONTHS).join("|");
  const rangeRe = new RegExp(
    String.raw`(?:с\s+)?(\d{1,2})(?:\s*[-–—]\s*(\d{1,2})|\s+по\s+(\d{1,2}))?\s+(${monthName})`,
    "gi",
  );
  for (const match of text.matchAll(rangeRe)) {
    if (skip(match.index ?? 0)) continue;
    const month = MONTHS[(match[4] ?? "").toLowerCase()];
    if (!month) continue;
    const startDay = Number(match[1]);
    const endDay = Number(match[2] || match[3] || match[1]);
    if (startDay < 1 || endDay > 31 || endDay < startDay || endDay - startDay > 10) continue;
    const index = match.index ?? 0;
    for (let day = startDay; day <= endDay; day++) {
      pushHit(hits, yearFor(month, day, post), index, index + match[0].length);
    }
  }

  if (options.relative === false) return hits;

  const afterTomorrow = /(?<![\p{L}\p{N}])послезавтра(?![\p{L}\p{N}])/iu;
  const tomorrow = /(?<![\p{L}\p{N}])завтра(?![\p{L}\p{N}])/iu;
  const today = /(?<![\p{L}\p{N}])сегодня(?![\p{L}\p{N}])/iu;
  const afterAt = text.search(afterTomorrow);
  if (afterAt >= 0) pushHit(hits, addDays(post, 2), afterAt, afterAt + "послезавтра".length);
  const tomorrowAt = text.search(tomorrow);
  if (tomorrowAt >= 0 && afterAt < 0)
    pushHit(hits, addDays(post, 1), tomorrowAt, tomorrowAt + "завтра".length);
  const todayAt = text.search(today);
  if (todayAt >= 0) pushHit(hits, addDays(post, 0), todayAt, todayAt + "сегодня".length);

  for (const match of text.matchAll(
    /(?<![\p{L}\p{N}])во?\s+(понедельник|вторник|сред[уе]|четверг|пятниц[уа]|суббот[уа]|воскресенье)(?![\p{L}\p{N}])/giu,
  )) {
    const name = (match[1] ?? "").toLowerCase();
    const weekday = WEEKDAYS[name];
    if (weekday === undefined) continue;
    const delta = (weekday - post.weekday + 7) % 7;
    const index = match.index ?? 0;
    pushHit(hits, addDays(post, delta), index, index + match[0].length);
  }

  return hits;
}
