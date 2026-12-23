import { latestAfishaDate } from "../archive/map.ts";
import { findDates, moscowYmd, ymdString } from "../extract/when.ts";
import { readEnv } from "../env.server.ts";
import { DEFAULT_CF_ACCOUNT } from "./clean.ts";

export type PosterEvent = {
  title: string | null;
  date: string | null;
  time: string | null;
  venue: string | null;
  price: string | null;
  details: string | null;
};

const VENUE_SOURCE = /gdk|dklenina|biblio|museum|muzey|park|lesen|kultur/i;
const MARKERS =
  /афиш|программ|мероприят|расписан|приглаша|приходите|ждем|ждём|выходн/i;

export function posterVisionEligible(post: {
  image?: string | null;
  text: string;
  title?: string;
  source: string;
  sourceTitle?: string;
  at: string;
}): boolean {
  if (!post.image?.trim()) return false;
  const text = `${post.title ?? ""}\n${post.text}`;
  if (latestAfishaDate(text, post.at)) return false;
  const venue = VENUE_SOURCE.test(post.source) || VENUE_SOURCE.test(post.sourceTitle ?? "");
  return venue || MARKERS.test(text);
}

export function visionCap(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number(readEnv("CLOUDFLARE_VISION_CAP", env) ?? 25);
  if (!Number.isFinite(raw)) return 25;
  return Math.min(100, Math.max(0, Math.floor(raw)));
}

function resolvePrintedDate(raw: string, postedAt: string): string | null {
  const text = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const hits = findDates(text, postedAt, { skipMeta: true, relative: false });
  if (hits[0]?.date) return hits[0].date;
  const post = moscowYmd(postedAt);
  const named = text.match(/(\d{1,2})\s+(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)/i);
  if (!post || !named) return null;
  const months: Record<string, number> = {
    января: 1, февраля: 2, марта: 3, апреля: 4, мая: 5, июня: 6,
    июля: 7, августа: 8, сентября: 9, октября: 10, ноября: 11, декабря: 12,
  };
  const month = months[named[2]!.toLowerCase()];
  const day = Number(named[1]);
  if (!month || day < 1 || day > 31) return null;
  let year = post.y;
  if (month < post.m - 1) year += 1;
  return ymdString(year, month, day);
}

export function parsePosterEvents(raw: unknown, postedAt: string): PosterEvent[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { events?: unknown }).events)
      ? (raw as { events: unknown[] }).events
      : [];
  const events: PosterEvent[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    const dateRaw = typeof row.date === "string" ? row.date : null;
    events.push({
      title: typeof row.title === "string" && row.title.trim() ? row.title.trim() : null,
      date: dateRaw ? resolvePrintedDate(dateRaw, postedAt) : null,
      time: typeof row.time === "string" && row.time.trim() ? row.time.trim() : null,
      venue: typeof row.venue === "string" && row.venue.trim() ? row.venue.trim() : null,
      price: typeof row.price === "string" && row.price.trim() ? row.price.trim() : null,
      details: typeof row.details === "string" && row.details.trim() ? row.details.trim() : null,
    });
  }
  return events;
}

export function posterText(events: readonly PosterEvent[]): string {
  return events
    .map((event) =>
      [event.title, event.date, event.time, event.venue, event.price, event.details].filter(Boolean).join(", "),
    )
    .filter(Boolean)
    .join("\n");
}

export function splitPosterId(parentId: string, date: string, index: number): string {
  return `${parentId}#${date}#${index}`;
}

export function splitPosterEvents(
  parentId: string,
  events: readonly PosterEvent[],
): { id: string; event: PosterEvent }[] {
  const dated = events.filter((event) => event.date);
  if (dated.length < 2) return [];
  return dated.map((event, index) => ({ id: splitPosterId(parentId, event.date!, index), event }));
}

let visionDay = "";
let visionUsed = 0;

export function takeVisionSlot(now: number, env: NodeJS.ProcessEnv = process.env): boolean {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Moscow" }).format(new Date(now));
  if (visionDay !== day) {
    visionDay = day;
    visionUsed = 0;
  }
  if (visionUsed >= visionCap(env)) return false;
  visionUsed += 1;
  return true;
}

export const VISION_PROMPT =
  "Read only the text printed on this poster. Return JSON {\"events\":[{\"title\":string|null,\"date\":string|null,\"time\":string|null,\"venue\":string|null,\"price\":string|null,\"details\":string|null}]}. If a field is not printed, use null. Do not invent dates, prices, places or names.";

export async function readPosterImage(
  imageUrl: string,
  postedAt: string,
  fetchImpl: typeof fetch,
  env: NodeJS.ProcessEnv = process.env,
): Promise<PosterEvent[]> {
  const token = readEnv("CLOUDFLARE_API_TOKEN", env);
  const account = readEnv("CLOUDFLARE_ACCOUNT_ID", env) || DEFAULT_CF_ACCOUNT;
  if (!token) return [];
  const image = await fetchImpl(imageUrl);
  if (!image.ok) throw new Error("image");
  const bytes = [...new Uint8Array(await image.arrayBuffer())];
  const response = await fetchImpl(
    `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/@cf/meta/llama-3.2-11b-vision-instruct`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ prompt: VISION_PROMPT, image: bytes, max_tokens: 700 }),
    },
  );
  if (!response.ok) throw new Error(`http ${response.status}`);
  const body = (await response.json()) as { result?: { response?: unknown } };
  const text = typeof body.result?.response === "string" ? body.result.response : JSON.stringify(body.result ?? {});
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  const parsed = JSON.parse(start >= 0 && end > start ? text.slice(start, end + 1) : text) as unknown;
  return parsePosterEvents(parsed, postedAt);
}
