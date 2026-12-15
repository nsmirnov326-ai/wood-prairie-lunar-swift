const MOSCOW = "Europe/Moscow";

export function moscowYmd(now: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: MOSCOW,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(now));
}

function addDays(ymd: string, days: number): string {
  const [year, month, day] = ymd.split("-").map(Number);
  const date = new Date(Date.UTC(year!, (month ?? 1) - 1, (day ?? 1) + days));
  return date.toISOString().slice(0, 10);
}

/**
 * Событие в афише до 23:59 Москвы дня окончания.
 * Диапазон уже свёрнут в последнюю дату. Без даты — 7 дней от публикации.
 */
export function afishaStillOn(
  eventDate: string | null | undefined,
  publishedAt: string | null | undefined,
  now: number,
): boolean {
  const today = moscowYmd(now);
  if (eventDate && /^\d{4}-\d{2}-\d{2}$/.test(eventDate)) return today <= eventDate;
  const published = publishedAt ? Date.parse(publishedAt) : Number.NaN;
  if (Number.isNaN(published)) return true;
  return today <= addDays(moscowYmd(published), 7);
}
