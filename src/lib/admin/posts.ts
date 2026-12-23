import { sharedStore } from "../archive/store.ts";
import { readEnv } from "../env.server.ts";
import { usableImage } from "../photos.ts";
import pg from "pg";
import { hideItem, saveManual, saveOverride } from "./store.ts";
import { mediaIdOf } from "./photo.ts";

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
};

function poolOf(url: string): pg.Pool {
  const host = globalThis as unknown as { __ksAdminPool?: pg.Pool; __ksAdminUrl?: string };
  if (host.__ksAdminPool && host.__ksAdminUrl === url) return host.__ksAdminPool;
  host.__ksAdminPool = new pg.Pool({ connectionString: url, max: 2 });
  host.__ksAdminUrl = url;
  return host.__ksAdminPool;
}

async function readyPool(): Promise<pg.Pool | null> {
  const url = readEnv("DATABASE_URL");
  if (!url) return null;
  const store = sharedStore();
  if (!store) return null;
  await store.migrate();
  return poolOf(url);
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
  override_headline: string | null;
  override_lead: string | null;
  override_body: string | null;
  override_category: string | null;
  override_image: string | null;
};

function shown(row: Row): AdminPost {
  const title = row.override_headline || row.rewritten_title || row.title;
  const lead = row.override_lead ?? row.rewritten_lead ?? row.lead;
  const body = row.override_body || row.rewritten_body || row.body;
  const image = row.override_image == null ? row.image_url : row.override_image || null;
  return {
    id: row.id,
    title,
    lead: lead || "",
    body,
    category: row.override_category || categoryOf(row.rubric),
    source: row.source,
    sourceTitle: row.source_title || row.source,
    url: row.url,
    image: usableImage(image),
    at: row.published_at ? new Date(row.published_at).toISOString() : null,
    manual: row.source === "krasno",
  };
}

const SELECT = `
  SELECT a.id, a.title, a.lead, a.body, a.rewritten_title, a.rewritten_lead, a.rewritten_body,
         a.rubric, a.source, a.source_title, a.url, a.image_url, a.published_at,
         o.headline AS override_headline, o.lead AS override_lead, o.body AS override_body,
         o.category AS override_category, o.image_url AS override_image
  FROM archive_items a
  LEFT JOIN admin_overrides o ON o.id = a.id
`;

export async function listAdminPosts(input: {
  q?: string;
  category?: string;
  source?: string;
}): Promise<AdminPostListItem[]> {
  const pool = await readyPool();
  if (!pool) return [];
  const q = (input.q ?? "").trim();
  const kinds = rubricFilter(input.category ?? "");
  const source = (input.source ?? "").trim();
  const result = await pool.query<Row>(
    `${SELECT}
     WHERE a.id NOT IN (SELECT id FROM admin_deleted)
       AND ($1::text = '' OR concat_ws(' ', a.title, a.lead, a.body, a.rewritten_title, a.rewritten_body, o.headline, o.body) ILIKE '%' || $1 || '%')
       AND ($2::text[] IS NULL OR a.rubric = ANY($2::text[]) OR o.category = $3)
       AND (
         $4::text = ''
         OR ($4 = 'manual' AND a.source = 'krasno')
         OR ($4 <> 'manual' AND (a.source = $4 OR a.source_title = $4))
       )
     ORDER BY a.published_at DESC NULLS LAST, a.id DESC
     LIMIT 300`,
    [q, kinds, input.category ?? "", source],
  );
  return result.rows.map((row) => {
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
    };
  });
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
}): Promise<string> {
  const headline = input.headline.trim();
  const body = input.body.trim();
  if (!headline || !body) throw new Error("text");
  if (input.id) {
    const current = await readAdminPost(input.id);
    if (!current) throw new Error("missing");
    const image = keptImage(input.imageUrl, current.image);
    if (current.manual) {
      return saveManual({
        id: current.id,
        headline,
        lead: input.lead,
        body,
        category: input.category,
        imageUrl: image ?? "",
        at: input.at ?? current.at ?? undefined,
      });
    }
    await saveOverride({
      id: current.id,
      headline,
      lead: input.lead,
      body,
      category: input.category,
      image_url: image ?? "",
    });
    return current.id;
  }
  const image = keptImage(input.imageUrl, null);
  return saveManual({
    headline,
    lead: input.lead,
    body,
    category: input.category,
    imageUrl: image ?? "",
    at: input.at,
  });
}

export async function deleteAdminPost(id: string): Promise<void> {
  const current = await readAdminPost(id);
  await hideItem(id, current?.url ?? "");
}
