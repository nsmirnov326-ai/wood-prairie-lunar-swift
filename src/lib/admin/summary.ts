import { moscowYmd } from "../afisha-window.ts";
import { adminSql, type SqlClient } from "./sql.ts";
import {
  classifyPublication,
  type PublicationStatus,
  type StatusTone,
} from "./status.ts";

export const SUMMARY_RECENT_LIMIT = 10;
export const SUMMARY_DAY_MS = 24 * 60 * 60 * 1000;

export const SUMMARY_LINKS = {
  published: "/admin/posts?tab=published",
  queued: "/admin/posts?tab=queued",
  photosPending: "/admin/photos?tab=pending",
  notPublished: "/admin/posts?tab=not_published",
  postErrors: "/admin/posts?tab=not_published",
  photoErrors: "/admin/photos?tab=failed",
  allPosts: "/admin/posts?tab=all",
  city: "/admin/status",
} as const;

export type SummaryRubric = "news" | "afisha" | "zhkh" | "transport";

export type SummaryPublishedToday = {
  total: number;
  news: number;
  afisha: number;
  zhkh: number;
  transport: number;
  href: string;
};

export type SummaryQueued = {
  posts: number;
  photos: number;
  href: string;
  photosHref: string;
};

export type SummaryNotPublished = {
  total: number;
  href: string;
};

export type SummaryErrors = {
  posts: number;
  photos: number;
  postsHref: string;
  photosHref: string;
};

export type SummaryRecentPost = {
  id: string;
  title: string;
  category: SummaryRubric;
  source: string;
  sourceTitle: string;
  at: string | null;
  status: PublicationStatus;
  statusLabel: string;
  statusReason: string | null;
  statusTone: StatusTone;
  href: string;
};

export type SummaryCitySlot = {
  title: string;
  state: "yes" | "no" | "unknown";
  line: string;
  lines: string[];
};

export type SummaryCity = {
  updatedAt: string | null;
  empty: boolean;
  slots: SummaryCitySlot[];
};

export type AdminSummary = {
  day: string;
  publishedToday: SummaryPublishedToday;
  queued: SummaryQueued;
  notPublished: SummaryNotPublished;
  errors24h: SummaryErrors;
  recent: SummaryRecentPost[];
  city: SummaryCity;
  links: typeof SUMMARY_LINKS;
};

type SummaryRow = {
  id: string;
  title: string;
  body: string;
  rewritten_title: string | null;
  rewritten_body: string | null;
  rubric: string;
  source: string;
  source_title: string;
  published_at: Date | string | null;
  hidden_reason: string | null;
  rewrite_attempts: number | string | null;
  override_id: string | null;
  override_headline: string | null;
  override_category: string | null;
};

const SELECT = `
  SELECT a.id, a.title, a.body, a.rewritten_title, a.rewritten_body,
         a.rubric, a.source, a.source_title, a.published_at,
         a.hidden_reason, a.rewrite_attempts,
         o.id AS override_id, o.headline AS override_headline, o.category AS override_category
  FROM archive_items a
  LEFT JOIN admin_overrides o ON o.id = a.id
  WHERE a.id NOT IN (SELECT id FROM admin_deleted)
  ORDER BY a.published_at DESC NULLS LAST, a.id DESC
`;

const CITY_QUIET: SummaryCity = {
  updatedAt: null,
  empty: true,
  slots: [
    { title: "Вода", state: "unknown", line: "Сейчас на сайте нет свежих сообщений", lines: [] },
    { title: "Свет", state: "unknown", line: "Сейчас на сайте нет свежих сообщений", lines: [] },
    { title: "Дороги", state: "unknown", line: "Сейчас на сайте нет свежих сообщений", lines: [] },
  ],
};

export function emptyAdminSummary(now = Date.now()): AdminSummary {
  return {
    day: moscowYmd(now),
    publishedToday: { total: 0, news: 0, afisha: 0, zhkh: 0, transport: 0, href: SUMMARY_LINKS.published },
    queued: { posts: 0, photos: 0, href: SUMMARY_LINKS.queued, photosHref: SUMMARY_LINKS.photosPending },
    notPublished: { total: 0, href: SUMMARY_LINKS.notPublished },
    errors24h: { posts: 0, photos: 0, postsHref: SUMMARY_LINKS.postErrors, photosHref: SUMMARY_LINKS.photoErrors },
    recent: [],
    city: CITY_QUIET,
    links: SUMMARY_LINKS,
  };
}

export function categoryOf(rubric: string, override?: string | null): SummaryRubric {
  const value = (override || rubric || "").trim();
  if (value === "water" || value === "power" || value === "zhkh") return "zhkh";
  if (value === "road" || value === "transport") return "transport";
  if (value === "afisha") return "afisha";
  return "news";
}

function stamp(value: Date | string | null): number | null {
  if (!value) return null;
  const time = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

function iso(value: Date | string | null): string | null {
  const time = stamp(value);
  return time == null ? null : new Date(time).toISOString();
}

function viewOf(row: SummaryRow) {
  return classifyPublication({
    source: row.source,
    title: row.override_headline || row.rewritten_title || row.title,
    body: row.body,
    hiddenReason: row.hidden_reason,
    rewrittenBody: row.rewritten_body,
    rewriteAttempts: Number(row.rewrite_attempts ?? 0) || 0,
    hasOverride: Boolean(row.override_id),
  });
}

function recentOf(row: SummaryRow): SummaryRecentPost {
  const view = viewOf(row);
  return {
    id: row.id,
    title: row.override_headline || row.rewritten_title || row.title,
    category: categoryOf(row.rubric, row.override_category),
    source: row.source,
    sourceTitle: row.source_title || row.source,
    at: iso(row.published_at),
    status: view.status,
    statusLabel: view.label,
    statusReason: view.reason,
    statusTone: view.tone,
    href: `/admin/edit/${encodeURIComponent(row.id)}`,
  };
}

async function photoCounts(sql: SqlClient): Promise<{ pending: number; failed: number }> {
  const result = await sql.query<{ pending: number; failed: number }>(
    `SELECT
       count(*) FILTER (WHERE a.image_url IS NOT NULL AND a.image_clean_state = 'pending')::int AS pending,
       count(*) FILTER (WHERE a.image_url IS NOT NULL AND a.image_clean_state = 'failed')::int AS failed
     FROM archive_items a
     WHERE a.image_url IS NOT NULL
       AND a.id NOT IN (SELECT id FROM admin_deleted)`,
  );
  return {
    pending: Number(result.rows[0]?.pending ?? 0) || 0,
    failed: Number(result.rows[0]?.failed ?? 0) || 0,
  };
}

function slotOf(
  title: string,
  slot: { state?: string; line?: string; lines?: { text: string }[] } | null | undefined,
): SummaryCitySlot {
  const state = slot?.state === "yes" || slot?.state === "no" ? slot.state : "unknown";
  const lines = (slot?.lines ?? []).map((row) => row.text).filter(Boolean);
  const line = (slot?.line ?? "").trim() || "Сейчас на сайте нет свежих сообщений";
  return { title, state, line, lines };
}

export function cityFromPages(pages: {
  updatedAt?: string | null;
  slots?: {
    water?: { state?: string; line?: string; lines?: { text: string }[] };
    power?: { state?: string; line?: string; lines?: { text: string }[] };
    road?: { state?: string; line?: string; lines?: { text: string }[] };
  };
} | null): SummaryCity {
  if (!pages?.slots) return CITY_QUIET;
  const slots = [
    slotOf("Вода", pages.slots.water),
    slotOf("Свет", pages.slots.power),
    slotOf("Дороги", pages.slots.road),
  ];
  const empty = slots.every((slot) => slot.state !== "yes");
  return {
    updatedAt: pages.updatedAt ?? null,
    empty,
    slots,
  };
}

async function readCityNow(): Promise<SummaryCity> {
  try {
    const { getCityPages } = await import("../city-feed.server.ts");
    return cityFromPages(await getCityPages());
  } catch {
    return CITY_QUIET;
  }
}

export async function readAdminSummary(input: {
  sql?: SqlClient | null;
  now?: number;
  city?: SummaryCity | null;
} = {}): Promise<AdminSummary> {
  const now = input.now ?? Date.now();
  const summary = emptyAdminSummary(now);
  const sql = input.sql === undefined ? await adminSql() : input.sql;
  const city = input.city === undefined ? await readCityNow() : (input.city ?? CITY_QUIET);
  summary.city = city;
  if (!sql) return summary;

  const [rows, photos] = await Promise.all([sql.query<SummaryRow>(SELECT), photoCounts(sql)]);
  const today = moscowYmd(now);
  const since = now - SUMMARY_DAY_MS;

  for (const row of rows.rows) {
    const view = viewOf(row);
    const at = stamp(row.published_at);
    if (view.status === "published" && at != null && moscowYmd(at) === today) {
      const rubric = categoryOf(row.rubric, row.override_category);
      summary.publishedToday.total += 1;
      summary.publishedToday[rubric] += 1;
    }
    if (view.status === "queued") summary.queued.posts += 1;
    if (view.status === "not_published") summary.notPublished.total += 1;
    if (view.tone === "fail" && at != null && at >= since && at <= now) summary.errors24h.posts += 1;
  }

  summary.queued.photos = photos.pending;
  summary.errors24h.photos = photos.failed;
  summary.recent = rows.rows.slice(0, SUMMARY_RECENT_LIMIT).map(recentOf);
  return summary;
}
