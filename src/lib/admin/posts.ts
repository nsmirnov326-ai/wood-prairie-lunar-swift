import { usableImage } from "../photos.ts";
import { photoThumbUrl } from "../photos/persist.ts";
import { hideItem, saveManual, saveOverride } from "./store.ts";
import { mediaIdOf } from "./photo.ts";
import { adminSql } from "./sql.ts";
import {
  asAdminTab,
  classifyPublication,
  photoCleanLabel,
  type AdminTab,
  type PublicationStatus,
  type StatusTone,
} from "./status.ts";

export type AdminPost = {
  id: string;
  title: string;
  lead: string;
  body: string;
  category: string;
  source: string;
  sourceTitle: string;
  url: string;
  image: string | null;
  at: string | null;
  manual: boolean;
  eventDate: string;
  eventTime: string;
  venue: string;
  address: string;
  price: string;
  organizerUrl: string;
  zhkhKind: string;
  places: string;
  status: PublicationStatus;
  statusLabel: string;
  statusReason: string | null;
  statusTone: StatusTone;
  hiddenReason: string | null;
  imageCleanState: string | null;
  photoLabel: string;
  imageOriginal: string | null;
  imageClean: string | null;
  imageShow: "clean" | "original";
  imageCleanedAt: string | null;
  imageCleanNote: string | null;
};

export type AdminPostListItem = {
  id: string;
  title: string;
  category: string;
  source: string;
  sourceTitle: string;
  at: string | null;
  manual: boolean;
  image: string | null;
  status: PublicationStatus;
  statusLabel: string;
  statusReason: string | null;
  statusTone: StatusTone;
  hiddenReason: string | null;
  imageCleanState: string | null;
  photoLabel: string;
};

export type AdminPostCounts = {
  published: number;
  not_published: number;
  queued: number;
  all: number;
};

export type AdminPostList = {
  items: AdminPostListItem[];
  counts: AdminPostCounts;
  sources: string[];
  tab: AdminTab;
};

async function readyPool() {
  return adminSql();
}

function categoryOf(rubric: string): string {
  if (rubric === "water" || rubric === "power" || rubric === "zhkh") return "zhkh";
  if (rubric === "road" || rubric === "transport") return "transport";
  if (rubric === "afisha") return "afisha";
  return "news";
}

function rubricFilter(category: string): string[] | null {
  if (category === "zhkh") return ["water", "power"];
  if (category === "transport") return ["road", "transport"];
  if (category === "afisha") return ["afisha"];
  if (category === "news") return ["news"];
  return null;
}

type Row = {
  id: string;
  title: string;
  lead: string;
  body: string;
  rewritten_title: string | null;
  rewritten_lead: string | null;
  rewritten_body: string | null;
  rubric: string;
  source: string;
  source_title: string;
  url: string;
  image_url: string | null;
  published_at: Date | null;
  hidden_reason: string | null;
  rewrite_attempts: number | string | null;
  image_clean_state: string | null;
  image_show: string | null;
  image_cleaned_at: Date | string | null;
  image_clean_note: string | null;
  has_original: boolean;
  has_clean: boolean;
  override_headline: string | null;
  override_lead: string | null;
  override_body: string | null;
  override_category: string | null;
  override_image: string | null;
  event_date: string | null;
  event_time: string | null;
  venue: string | null;
  address: string | null;
  price: string | null;
  outages: unknown;
  override_event_date: string | null;
  override_event_time: string | null;
  override_venue: string | null;
  override_address: string | null;
  override_price: string | null;
  override_organizer: string | null;
  override_zhkh_kind: string | null;
  override_places: string | null;
  override_id: string | null;
};

function publicationOf(row: Row) {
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

function shown(row: Row): AdminPost {
  const title = row.override_headline || row.rewritten_title || row.title;
  const lead = row.override_lead ?? row.rewritten_lead ?? row.lead;
  const body = row.override_body || row.rewritten_body || row.body;
  const image = row.override_image == null ? row.image_url : row.override_image || null;
  const view = publicationOf(row);
  const usable = usableImage(image);
  return {
    id: row.id,
    title,
    lead: lead || "",
    body,
    category: row.override_category || categoryOf(row.rubric),
    source: row.source,
    sourceTitle: row.source_title || row.source,
    url: row.url,
    image: usable,
    at: row.published_at ? new Date(row.published_at).toISOString() : null,
    manual: row.source === "krasno",
    eventDate: row.override_event_date || row.event_date || "",
    eventTime: row.override_event_time || row.event_time || "",
    venue: row.override_venue || row.venue || "",
    address: row.override_address || row.address || "",
    price: row.override_price || row.price || "",
    organizerUrl:
      row.override_organizer ||
      (categoryOf(row.override_category || row.rubric) === "afisha" && /^https?:\/\//i.test(row.url) && !row.url.includes("krasno.local")
        ? row.url
        : ""),
    zhkhKind: row.override_zhkh_kind || (row.rubric === "power" ? "power" : categoryOf(row.rubric) === "zhkh" ? "water" : ""),
    places: row.override_places || row.address || "",
    status: view.status,
    statusLabel: view.label,
    statusReason: view.reason,
    statusTone: view.tone,
    hiddenReason: row.hidden_reason,
    imageCleanState: row.image_clean_state,
    photoLabel: photoCleanLabel(row.image_clean_state, Boolean(usable || row.image_url)),
    imageOriginal: row.has_original ? photoThumbUrl(row.id, "original") : null,
    imageClean: row.has_clean ? photoThumbUrl(row.id, "clean") : null,
    imageShow: row.image_show === "original" ? "original" : "clean",
    imageCleanedAt: isoStamp(row.image_cleaned_at),
    imageCleanNote: row.image_clean_note?.trim() || null,
  };
}

function isoStamp(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : value;
}

const SELECT = `
  SELECT a.id, a.title, a.lead, a.body, a.rewritten_title, a.rewritten_lead, a.rewritten_body,
         a.rubric, a.source, a.source_title, a.url, a.image_url, a.published_at,
         a.hidden_reason, a.rewrite_attempts, a.image_clean_state, a.image_show,
         a.image_cleaned_at, a.image_clean_note,
         (a.image_original IS NOT NULL OR a.image_url IS NOT NULL) AS has_original,
         (a.image_clean IS NOT NULL) AS has_clean,
         o.id AS override_id,
         o.headline AS override_headline, o.lead AS override_lead, o.body AS override_body,
         o.category AS override_category, o.image_url AS override_image,
         to_char(a.event_date, 'YYYY-MM-DD') AS event_date, a.event_time, a.venue, a.address, a.price, a.outages,
         o.event_date AS override_event_date, o.event_time AS override_event_time, o.venue AS override_venue,
         o.address AS override_address, o.price AS override_price, o.organizer_url AS override_organizer,
         o.zhkh_kind AS override_zhkh_kind, o.places AS override_places
  FROM archive_items a
  LEFT JOIN admin_overrides o ON o.id = a.id
`;

const FILTER = `
     WHERE a.id NOT IN (SELECT id FROM admin_deleted)
       AND ($1::text = '' OR concat_ws(' ', a.title, a.lead, a.body, a.rewritten_title, a.rewritten_body, o.headline, o.body) ILIKE '%' || $1 || '%')
       AND ($2::text[] IS NULL OR a.rubric = ANY($2::text[]) OR o.category = $3)
       AND (
         $4::text = ''
         OR ($4 = 'manual' AND a.source = 'krasno')
         OR ($4 <> 'manual' AND (a.source = $4 OR a.source_title = $4))
       )
`;

function emptyCounts(): AdminPostCounts {
  return { published: 0, not_published: 0, queued: 0, all: 0 };
}

function listItem(row: Row): AdminPostListItem {
  const post = shown(row);
  return {
    id: post.id,
    title: post.title,
    category: post.category,
    source: post.source,
    sourceTitle: post.sourceTitle,
    at: post.at,
    manual: post.manual,
    image: post.image,
    status: post.status,
    statusLabel: post.statusLabel,
    statusReason: post.statusReason,
    statusTone: post.statusTone,
    hiddenReason: post.hiddenReason,
    imageCleanState: post.imageCleanState,
    photoLabel: post.photoLabel,
  };
}

export async function listAdminPosts(input: {
  q?: string;
  category?: string;
  source?: string;
  tab?: string;
}): Promise<AdminPostList> {
  const tab = asAdminTab(input.tab);
  const pool = await readyPool();
  if (!pool) return { items: [], counts: emptyCounts(), sources: [], tab };
  const q = (input.q ?? "").trim();
  const kinds = rubricFilter(input.category ?? "");
  const source = (input.source ?? "").trim();
  const result = await pool.query<Row>(
    `${SELECT}
     ${FILTER}
     ORDER BY a.published_at DESC NULLS LAST, a.id DESC`,
    [q, kinds, input.category ?? "", source],
  );
  const classified = result.rows.map((row) => ({ row, item: listItem(row) }));
  const counts = emptyCounts();
  const sources = new Set<string>();
  for (const entry of classified) {
    counts.all += 1;
    counts[entry.item.status] += 1;
    if (entry.item.sourceTitle) sources.add(entry.item.sourceTitle);
  }
  const items = classified
    .filter((entry) => tab === "all" || entry.item.status === tab)
    .slice(0, 300)
    .map((entry) => entry.item);
  return {
    items,
    counts,
    sources: [...sources].sort((a, b) => a.localeCompare(b, "ru")),
    tab,
  };
}

export async function readAdminPost(id: string): Promise<AdminPost | null> {
  const pool = await readyPool();
  if (!pool) return null;
  const result = await pool.query<Row>(
    `${SELECT}
     WHERE a.id = $1 AND a.id NOT IN (SELECT id FROM admin_deleted)`,
    [id],
  );
  const row = result.rows[0];
  return row ? shown(row) : null;
}

async function forgetRewrite(id: string): Promise<void> {
  try {
    const { resultsStore } = await import("../llm/results.ts");
    const store = resultsStore();
    const snapshot = await Promise.resolve(store.read(Date.now()));
    if (!snapshot.items[id]) return;
    const items = { ...snapshot.items };
    delete items[id];
    await Promise.resolve(store.write({ ...snapshot, items }));
  } catch {
    // Очередь в архиве уже сброшена. Снимок модели догонит на следующем обходе.
  }
}

export async function retryAdminRewrite(id: string): Promise<void> {
  const current = await readAdminPost(id);
  if (!current) throw new Error("missing");
  if (current.manual) throw new Error("manual");
  if (current.hiddenReason === "admin") throw new Error("status");
  if (current.status !== "not_published") throw new Error("status");
  const pool = await readyPool();
  if (!pool) throw new Error("store");
  await pool.query(
    `UPDATE archive_items
     SET hidden_reason = NULL,
         rewrite_attempts = 0,
         rewritten_title = NULL,
         rewritten_lead = NULL,
         rewritten_body = NULL
     WHERE id = $1
       AND id NOT IN (SELECT id FROM admin_deleted)
       AND id NOT IN (SELECT id FROM admin_overrides)
       AND source <> 'krasno'
       AND COALESCE(hidden_reason, '') <> 'admin'`,
    [id],
  );
  await forgetRewrite(id);
}

/** Ручной запуск из очереди: сбрасывает попытки и сразу отдаёт запись в DeepSeek. */
export async function runNowAdminRewrite(id: string): Promise<void> {
  const current = await readAdminPost(id);
  if (!current) throw new Error("missing");
  if (current.manual) throw new Error("manual");
  if (current.status !== "queued") throw new Error("status");
  const pool = await readyPool();
  if (!pool) throw new Error("store");
  await pool.query(
    `UPDATE archive_items
     SET hidden_reason = NULL,
         rewrite_attempts = 0
     WHERE id = $1
       AND id NOT IN (SELECT id FROM admin_deleted)
       AND id NOT IN (SELECT id FROM admin_overrides)
       AND source <> 'krasno'`,
    [id],
  );
  await forgetRewrite(id);
}

export async function kickAdminRewrite(id: string): Promise<void> {
  const { runLlmForPost } = await import("../llm/run.ts");
  await runLlmForPost(id);
}

async function clearHidden(id: string): Promise<void> {
  const pool = await readyPool();
  if (!pool) return;
  await pool.query(
    `UPDATE archive_items
     SET hidden_reason = NULL, rewrite_attempts = 0
     WHERE id = $1
       AND COALESCE(hidden_reason, '') <> 'admin'`,
    [id],
  );
}

export async function setManualHidden(id: string, hidden: boolean): Promise<void> {
  const current = await readAdminPost(id);
  if (!current) throw new Error("missing");
  const pool = await readyPool();
  if (!pool) throw new Error("store");
  if (hidden) {
    if (current.status !== "published" && current.hiddenReason !== "admin") throw new Error("status");
    await pool.query(
      `UPDATE archive_items
       SET hidden_reason = 'admin',
           image_clean_state = CASE WHEN image_clean_state = 'pending' THEN 'none' ELSE image_clean_state END
       WHERE id = $1
         AND id NOT IN (SELECT id FROM admin_deleted)`,
      [id],
    );
    return;
  }
  if (current.hiddenReason !== "admin") throw new Error("status");
  await pool.query(
    `UPDATE archive_items
     SET hidden_reason = NULL,
         image_clean_state = CASE
           WHEN image_url IS NOT NULL
            AND COALESCE(image_clean, '') = ''
            AND COALESCE(image_clean_state, 'none') = 'none'
            AND (
              source = 'krasno'
              OR id IN (SELECT id FROM admin_overrides)
              OR COALESCE(rewritten_body, '') <> ''
            )
           THEN 'pending'
           ELSE image_clean_state
         END
     WHERE id = $1
       AND hidden_reason = 'admin'
       AND id NOT IN (SELECT id FROM admin_deleted)`,
    [id],
  );
}

function keptImage(next: string | undefined, current: string | null): string | null {
  if (next === undefined) return current;
  const value = next.trim();
  if (!value) return null;
  if (mediaIdOf(value)) return value;
  if (current && value === current && usableImage(value)) return value;
  throw new Error("image");
}

export async function publishAdminPost(input: {
  id?: string;
  headline: string;
  lead: string;
  body: string;
  category: string;
  imageUrl?: string;
  at?: string;
  eventDate?: string;
  eventTime?: string;
  venue?: string;
  address?: string;
  price?: string;
  organizerUrl?: string;
  zhkhKind?: string;
  places?: string;
}): Promise<string> {
  const headline = input.headline.trim();
  const body = input.body.trim();
  if (!headline || !body) throw new Error("text");
  if (input.category === "afisha" && !/^\d{4}-\d{2}-\d{2}$/.test(input.eventDate ?? "")) throw new Error("date");
  if (input.organizerUrl?.trim() && !/^https?:\/\//i.test(input.organizerUrl.trim())) throw new Error("link");
  const desk = {
    eventDate: input.eventDate,
    eventTime: input.eventTime,
    venue: input.venue,
    address: input.address,
    price: input.price,
    organizerUrl: input.organizerUrl,
    zhkhKind: input.zhkhKind,
    places: input.places,
  };
  if (input.id) {
    const current = await readAdminPost(input.id);
    if (!current) throw new Error("missing");
    const image = keptImage(input.imageUrl, current.image);
    if (current.manual) {
      const id = await saveManual({
        id: current.id,
        headline,
        lead: input.lead,
        body,
        category: input.category,
        imageUrl: image ?? "",
        at: input.at ?? current.at ?? undefined,
        ...desk,
      });
      await clearHidden(id);
      return id;
    }
    await saveOverride({
      id: current.id,
      headline,
      lead: input.lead,
      body,
      category: input.category,
      image_url: image ?? "",
      event_date: desk.eventDate,
      event_time: desk.eventTime,
      venue: desk.venue,
      address: desk.address,
      price: desk.price,
      organizer_url: desk.organizerUrl,
      zhkh_kind: desk.zhkhKind,
      places: desk.places,
    });
    await clearHidden(current.id);
    return current.id;
  }
  const image = keptImage(input.imageUrl, null);
  const id = await saveManual({
    headline,
    lead: input.lead,
    body,
    category: input.category,
    imageUrl: image ?? "",
    at: input.at,
    ...desk,
  });
  await clearHidden(id);
  return id;
}

export async function deleteAdminPost(id: string): Promise<void> {
  const current = await readAdminPost(id);
  await hideItem(id, current?.url ?? "");
}

export { asAdminTab };
