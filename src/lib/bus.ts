export type BusStop = { name: string; lat?: number; lon?: number };

export type BusRoute = {
  id: string;
  number: string;
  name: string;
  forward: BusStop[];
  back: BusStop[];
  weekday: string[];
  weekend: string[];
  travelTime?: string;
  intervalWeekday?: string;
  intervalWeekend?: string;
  hours?: string;
  note?: string;
  weekdayBack?: string[];
  weekendBack?: string[];
  forwardLabel?: string;
  backLabel?: string;
};

export function directionLabel(route: BusRoute, back: boolean): string {
  if (back) return route.backLabel?.trim() || "В Красноармейск";
  return route.forwardLabel?.trim() || "Из Красноармейска";
}

export function timesFor(route: BusRoute, back: boolean, weekend: boolean): string[] {
  if (back) return (weekend ? route.weekendBack : route.weekdayBack) ?? [];
  return weekend ? route.weekend : route.weekday;
}

export function intervalFor(route: BusRoute, weekend: boolean): string {
  const value = weekend ? route.intervalWeekend : route.intervalWeekday;
  return value?.trim() || "—";
}

function cleanInterval(value: string | undefined): string {
  const text = value?.trim() ?? "";
  return text && text !== "—" ? text : "";
}

/** Одна строка интервала: будни и выходные вместе, если они разные. */
export function intervalLine(route: BusRoute): string {
  const weekday = cleanInterval(route.intervalWeekday);
  const weekend = cleanInterval(route.intervalWeekend);
  if (weekday && weekend && weekday !== weekend) return `Будни: ${weekday}. Выходные: ${weekend}.`;
  return weekday || weekend || "—";
}

export function stopsWord(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} остановка`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} остановки`;
  return `${count} остановок`;
}

export function groupDepartures(times: readonly string[]): { hour: string; minutes: string[] }[] {
  const groups: { hour: string; minutes: string[] }[] = [];
  for (const time of times) {
    const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
    if (!match) continue;
    const hour = match[1]!.padStart(2, "0");
    const last = groups[groups.length - 1];
    if (last && last.hour === hour) last.minutes.push(match[2]!);
    else groups.push({ hour, minutes: [match[2]!] });
  }
  return groups;
}

export function routeEnds(route: BusRoute, back = false): string {
  const stops = back ? route.back : route.forward;
  const list = stops.length ? stops : route.forward;
  if (list.length >= 2) return `${list[0]!.name} → ${list[list.length - 1]!.name}`;
  return route.name;
}

export function moscowMinutes(now: number): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Moscow",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    weekday: "short",
  }).formatToParts(new Date(now));
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? 0);
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? 0);
  const weekday = parts.find((part) => part.type === "weekday")?.value ?? "";
  return hour * 60 + minute + (weekday === "Sat" || weekday === "Sun" ? 100000 : 0);
}

export function nextBus(times: readonly string[], now: number): { time: string; minutes: number } | null {
  const clock = moscowMinutes(now) % 100000;
  const parsed = times
    .map((time) => {
      const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
      if (!match) return null;
      return { time: `${match[1]!.padStart(2, "0")}:${match[2]}`, at: Number(match[1]) * 60 + Number(match[2]) };
    })
    .filter((item): item is { time: string; at: number } => Boolean(item))
    .sort((a, b) => a.at - b.at);
  const upcoming = parsed.find((item) => item.at >= clock) ?? parsed[0];
  if (!upcoming) return null;
  const minutes = upcoming.at >= clock ? upcoming.at - clock : upcoming.at + 24 * 60 - clock;
  return { time: upcoming.time, minutes };
}

export function isWeekend(now: number): boolean {
  return moscowMinutes(now) >= 100000;
}
