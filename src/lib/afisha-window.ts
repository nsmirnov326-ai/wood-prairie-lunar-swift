const MOSCOW = "Europe/Moscow";

export function moscowYmd(now: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: MOSCOW,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(now));
}

/**
 * Событие в афише до 23:59 Москвы последней даты, пропадает в 00:00 следующего дня.
 * Без разобранной даты не снимаем: оно остаётся, пока дату не поставят.
 */
export function afishaStillOn(
  eventDate: string | null | undefined,
  _publishedAt: string | null | undefined,
  now: number,
): boolean {
  if (!eventDate || !/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) return true;
  return moscowYmd(now) <= eventDate;
}
