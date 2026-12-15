export type BusStop = { name: string; lat?: number; lon?: number };

export type BusRoute = {
  id: string;
  number: string;
  name: string;
  forward: BusStop[];
  back: BusStop[];
  weekday: string[];
  weekend: string[];
};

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
