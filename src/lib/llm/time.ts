const MOSCOW = "Europe/Moscow";

/** Календарный день Europe/Moscow, YYYY-MM-DD. Смена суток — полночь по Москве. */
export function moscowDay(now: number): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: MOSCOW,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(now));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
