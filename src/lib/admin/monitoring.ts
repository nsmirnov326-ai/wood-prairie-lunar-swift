import { moscowYmd } from "../afisha-window.ts";
import pipelineFile from "../data/pipeline.json" with { type: "json" };
import { humanCleanError } from "../photos/clean.ts";
import { readPhotoLedger } from "../photos/ledger.ts";
import { adminSql, type SqlClient } from "./sql.ts";
import { classifyPublication } from "./status.ts";
import { SUMMARY_DAY_MS, SUMMARY_LINKS } from "./summary.ts";

export const MONITOR_HOUR_MS = 60 * 60 * 1000;
export const MONITOR_DAY_MS = SUMMARY_DAY_MS;
export const MONITOR_SILENT_MS = MONITOR_DAY_MS;
export const MONITOR_CRAWL_WARN_MS = 60 * 60 * 1000;
export const MONITOR_CRAWL_ERROR_MS = 6 * 60 * 60 * 1000;

export const MONITOR_LINKS = {
  notPublished: SUMMARY_LINKS.notPublished,
  queued: SUMMARY_LINKS.queued,
  photosFailed: SUMMARY_LINKS.photoErrors,
  sources: "/admin/monitoring#istochniki",
} as const;

export type HealthLevel = "ok" | "warn" | "error";

export type MonitorHealth = {
  id: "collect" | "rewrite" | "photos";
  title: string;
  status: HealthLevel;
  label: string;
  detail: string;
};

export type MonitorAttention = {
  id: string;
  title: string;
  detail: string;
  href: string;
  count: number;
};

export type MonitorFailure = {
  reason: string;
  count: number;
  kind: "publication" | "photo";
};

export type SourceAccess = "ok" | "silent" | "error";

export type MonitorSource = {
  id: string;
  title: string;
  lastPostAt: string | null;
  lastPostLabel: string;
  published24h: number;
  status: SourceAccess;
  statusLabel: "Работает" | "Нет новых постов" | "Ошибка загрузки";
};

export type AdminMonitoring = {
  health: MonitorHealth[];
  attention: MonitorAttention[];
  failures: MonitorFailure[];
  sources: MonitorSource[];
  calm: boolean;
  calmLine: string;
};

export type MonitorDigestSource = {
  id: string;
  title: string;
  ok: boolean;
  note?: string;
};

export type MonitorDigest = {
  updatedAt: string | null;
  sources: MonitorDigestSource[];
};

export type MonitorImages = {
  cfEnabled: boolean;
  cfLastError: string | null;
  cfLastErrorAt: string | null;
  cfLastOkAt: string | null;
};

export type MonitorLlm = {
  enabled: boolean;
  lastRunAt: string | null;
  lastError: string | null;
};

export type MonitorCatalogSource = {
  id: string;
  title: string;
};

type MonitorRow = {
  id: string;
  title: string;
  body: string;
  rewritten_title: string | null;
  rewritten_body: string | null;
  source: string;
  source_title: string;
  published_at: Date | string | null;
  first_seen: Date | string | null;
  last_seen: Date | string | null;
  hidden_reason: string | null;
  rewrite_attempts: number | string | null;
  override_id: string | null;
  override_headline: string | null;
  image_url: string | null;
  image_clean_state: string | null;
  image_clean_error: string | null;
};

const SELECT = `
  SELECT a.id, a.title, a.body, a.rewritten_title, a.rewritten_body,
         a.source, a.source_title, a.published_at, a.first_seen, a.last_seen,
         a.hidden_reason, a.rewrite_attempts,
         o.id AS override_id, o.headline AS override_headline,
         a.image_url, a.image_clean_state, a.image_clean_error
  FROM archive_items a
  LEFT JOIN admin_overrides o ON o.id = a.id
  WHERE a.id NOT IN (SELECT id FROM admin_deleted)
  ORDER BY a.published_at DESC NULLS LAST, a.id DESC
`;

const CALM_LINE = "Всё работает штатно, вмешательство не требуется";

const SOURCE_LABEL: Record<SourceAccess, MonitorSource["statusLabel"]> = {
  ok: "Работает",
  silent: "Нет новых постов",
  error: "Ошибка загрузки",
};

export function catalogSources(
  file: { pipeline?: { handle?: string; title?: string }[] } = pipelineFile,
): MonitorCatalogSource[] {
  return (file.pipeline ?? [])
    .map((entry) => ({
      id: (entry.handle ?? "").trim(),
      title: (entry.title ?? entry.handle ?? "").trim(),
    }))
    .filter((entry) => entry.id);
}

function stamp(value: Date | string | null | undefined): number | null {
  if (!value) return null;
  const time = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

function plural(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(n) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
}

export function relativeAgo(now: number, at: number | null): string {
  if (at == null) return "ещё не было";
  const delta = Math.max(0, now - at);
  const minutes = Math.floor(delta / 60_000);
  if (minutes < 1) return "только что";
  if (minutes < 60) return `${minutes} ${plural(minutes, "минуту", "минуты", "минут")} назад`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${plural(hours, "час", "часа", "часов")} назад`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} ${plural(days, "день", "дня", "дней")} назад`;
  return moscowDate(at);
}

export function moscowDate(at: number): string {
  return new Date(at).toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
    timeZone: "Europe/Moscow",
  });
}

export function lastPostLabel(now: number, at: number | null): string {
  if (at == null) return "Постов ещё не было";
  if (now - at < 2 * MONITOR_DAY_MS) return relativeAgo(now, at);
  return moscowDate(at);
}

/** Понятная причина сбоя редактуры. Технические коды в ответ не попадают. */
export function humanRewriteError(raw: string | null | undefined): string {
  const text = (raw ?? "").replace(/\s+/g, " ").trim();
  if (!text) return "Редактура DeepSeek не справилась с материалом";
  if (/finish\s*=\s*length|оборвал|truncated|cut off/i.test(text)) {
    return "Ответ DeepSeek оборвался на середине";
  }
  if (/\b401\b|\b403\b|unauthorized|forbidden|ключ/i.test(text)) {
    return "DeepSeek отклонил ключ доступа";
  }
  if (/\b429\b|rate.?limit|too many|quota|частот/i.test(text)) {
    return "DeepSeek временно ограничил частоту запросов";
  }
  if (/timeout|timed out|aborted|время ожидания/i.test(text)) {
    return "Превышено время ожидания DeepSeek";
  }
  if (/network|econn|enotfound|socket|fetch|нет связи|сетев/i.test(text)) {
    return "Нет связи с DeepSeek";
  }
  if (/verbatim|похож на исходн/i.test(text)) {
    return "Пересказ слишком похож на исходный текст";
  }
  if (/\bempty\b|пустой ответ/i.test(text)) {
    return "DeepSeek вернул пустой ответ";
  }
  if (/http\s*\d+/i.test(text)) {
    return "DeepSeek не принял запрос";
  }
  if (/^[А-Яа-яЁё]/.test(text) && !/[{[]/.test(text)) return text.slice(0, 180);
  return "Редактура DeepSeek не справилась с материалом";
}

export function humanSourceError(raw: string | null | undefined): string {
  const text = (raw ?? "").replace(/\s+/g, " ").trim();
  if (!text) return "Источник не загрузился";
  if (/timeout|timed out|aborted|время ожидания/i.test(text)) return "Источник не ответил вовремя";
  if (/пустой ответ|empty/i.test(text)) return "Источник вернул пустую страницу";
  if (/нет адреса/i.test(text)) return "У источника не указан адрес";
  if (/ключ VK не задан/i.test(text)) return "Ключ VK не задан";
  if (/HTTP\s*40[13]|unauthorized|forbidden/i.test(text)) return "Источник закрыл доступ";
  if (/HTTP\s*\d+/i.test(text)) return "Источник ответил ошибкой";
  if (/network|econn|enotfound|socket|fetch|сеть|unreachable/i.test(text)) return "Нет связи с источником";
  if (/^[А-Яа-яЁё]/.test(text) && !/[{[]/.test(text)) return text.slice(0, 180);
  return "Источник не загрузился";
}

function viewOf(row: MonitorRow) {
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

function healthLabel(status: HealthLevel): string {
  if (status === "ok") return "Всё спокойно";
  if (status === "warn") return "Стоит взглянуть";
  return "Нужна проверка";
}

function addReason(map: Map<string, MonitorFailure>, kind: MonitorFailure["kind"], reason: string) {
  const key = `${kind}:${reason}`;
  const current = map.get(key);
  if (current) current.count += 1;
  else map.set(key, { reason, count: 1, kind });
}

function photoLastLine(images: MonitorImages | null, now: number): string {
  if (!images) return "Состояние чистки сейчас не читается.";
  const lastOk = stamp(images.cfLastOkAt);
  const lastError = stamp(images.cfLastErrorAt);
  if (images.cfLastError && (lastError == null || lastOk == null || lastError >= lastOk)) {
    const when = lastError == null ? "" : ` ${relativeAgo(now, lastError)}`;
    return `Последняя попытка не удалась${when}: ${humanCleanError(images.cfLastError)}.`;
  }
  if (lastOk != null) return `Последняя удачная чистка ${relativeAgo(now, lastOk)}.`;
  return "Удачных чисток пока не было.";
}

export function emptyAdminMonitoring(): AdminMonitoring {
  return {
    health: [
      {
        id: "collect",
        title: "Сбор новостей",
        status: "warn",
        label: healthLabel("warn"),
        detail: "Архив сейчас недоступен, свежесть ленты не проверить.",
      },
      {
        id: "rewrite",
        title: "Редактура DeepSeek",
        status: "warn",
        label: healthLabel("warn"),
        detail: "Очередь редактуры сейчас не читается.",
      },
      {
        id: "photos",
        title: "Чистка фото Cloudflare",
        status: "warn",
        label: healthLabel("warn"),
        detail: "Книжка фото сейчас не читается.",
      },
    ],
    attention: [],
    failures: [],
    sources: catalogSources().map((source) => ({
      id: source.id,
      title: source.title,
      lastPostAt: null,
      lastPostLabel: "Постов ещё не было",
      published24h: 0,
      status: "silent",
      statusLabel: SOURCE_LABEL.silent,
    })),
    calm: false,
    calmLine: CALM_LINE,
  };
}

async function readLiveDigest(): Promise<MonitorDigest | null> {
  try {
    const { peekCachedDigest } = await import("../city-feed.server.ts");
    const digest = peekCachedDigest();
    if (!digest) return null;
    return {
      updatedAt: digest.updatedAt ?? null,
      sources: (digest.sources ?? []).map((source) => ({
        id: source.id,
        title: source.title,
        ok: source.ok,
        note: source.note,
      })),
    };
  } catch {
    return null;
  }
}

async function readLiveLlm(now: number): Promise<MonitorLlm> {
  try {
    const { readLlmConfig } = await import("../llm/config.ts");
    const { budgetStore } = await import("../llm/budget.ts");
    const { resultsStore } = await import("../llm/results.ts");
    const config = readLlmConfig();
    const budget = await Promise.resolve(budgetStore().read(now));
    const snapshot = await Promise.resolve(resultsStore().read(now));
    return {
      enabled: config.enabled,
      lastRunAt: budget.lastRunAt,
      lastError: snapshot.lastError ?? null,
    };
  } catch {
    return { enabled: false, lastRunAt: null, lastError: null };
  }
}

async function readLiveImages(now: number): Promise<MonitorImages | null> {
  try {
    const { imageStatus } = await import("../photos/run.ts");
    const images = await imageStatus(now);
    return {
      cfEnabled: Boolean(images.cfEnabled),
      cfLastError: images.cfLastError,
      cfLastErrorAt: images.cfLastErrorAt,
      cfLastOkAt: images.cfLastOkAt,
    };
  } catch {
    return null;
  }
}

export async function readAdminMonitoring(input: {
  sql?: SqlClient | null;
  now?: number;
  digest?: MonitorDigest | null;
  llm?: MonitorLlm | null;
  images?: MonitorImages | null;
  catalog?: MonitorCatalogSource[];
} = {}): Promise<AdminMonitoring> {
  const now = input.now ?? Date.now();
  const sql = input.sql === undefined ? await adminSql() : input.sql;
  const catalog = input.catalog ?? catalogSources();
  if (!sql) return emptyAdminMonitoring();

  const digest = input.digest === undefined ? await readLiveDigest() : input.digest;
  const llm = input.llm === undefined ? await readLiveLlm(now) : (input.llm ?? { enabled: false, lastRunAt: null, lastError: null });
  const images = input.images === undefined ? await readLiveImages(now) : input.images;

  const [rows, photos] = await Promise.all([
    sql.query<MonitorRow>(SELECT),
    readPhotoLedger(sql, { tab: "all", limit: 1 }),
  ]);

  const today = moscowYmd(now);
  const since = now - MONITOR_DAY_MS;
  const stuckBefore = now - MONITOR_HOUR_MS;

  let rewrittenToday = 0;
  let queued = 0;
  let failed24h = 0;
  let stuck = 0;
  let latestPostAt: number | null = null;
  const lastBySource = new Map<string, number>();
  const publishedBySource = new Map<string, number>();
  const reasons = new Map<string, MonitorFailure>();

  for (const row of rows.rows) {
    const view = viewOf(row);
    const at = stamp(row.published_at);
    const seen = stamp(row.last_seen) ?? stamp(row.first_seen) ?? at;
    const waitedFrom = stamp(row.first_seen) ?? at;
    if (at != null && (latestPostAt == null || at > latestPostAt)) latestPostAt = at;
    if (row.source && at != null) {
      const prev = lastBySource.get(row.source);
      if (prev == null || at > prev) lastBySource.set(row.source, at);
    }
    if (view.status === "published" && at != null && at >= since && at <= now) {
      publishedBySource.set(row.source, (publishedBySource.get(row.source) ?? 0) + 1);
    }
    if (
      row.source !== "krasno" &&
      (row.rewritten_body ?? "").trim() &&
      seen != null &&
      moscowYmd(seen) === today
    ) {
      rewrittenToday += 1;
    }
    if (view.status === "queued") {
      queued += 1;
      const attempts = Number(row.rewrite_attempts ?? 0) || 0;
      if (attempts === 0 && waitedFrom != null && waitedFrom <= stuckBefore) stuck += 1;
    }
    if (view.tone === "fail" && at != null && at >= since && at <= now) {
      failed24h += 1;
      addReason(reasons, "publication", view.reason || "Ошибка редактуры DeepSeek");
    }
    if (row.image_url && row.image_clean_state === "failed") {
      addReason(reasons, "photo", humanCleanError(row.image_clean_error));
    }
  }

  const digestById = new Map((digest?.sources ?? []).map((source) => [source.id, source]));
  const crawlAt = stamp(digest?.updatedAt ?? null);
  const lastCollectAt = Math.max(latestPostAt ?? 0, crawlAt ?? 0) || null;

  const sources: MonitorSource[] = catalog.map((entry) => {
    const live = digestById.get(entry.id);
    const lastAt = lastBySource.get(entry.id) ?? null;
    let status: SourceAccess = "ok";
    if (live && !live.ok) status = "error";
    else if (lastAt == null || now - lastAt > MONITOR_SILENT_MS) status = "silent";
    return {
      id: entry.id,
      title: entry.title || live?.title || entry.id,
      lastPostAt: lastAt == null ? null : new Date(lastAt).toISOString(),
      lastPostLabel: lastPostLabel(now, lastAt),
      published24h: publishedBySource.get(entry.id) ?? 0,
      status,
      statusLabel: SOURCE_LABEL[status],
    };
  });

  const brokenSources = sources.filter((source) => source.status !== "ok");
  const errorSources = sources.filter((source) => source.status === "error");
  const silentSources = sources.filter((source) => source.status === "silent");

  let collectStatus: HealthLevel = "ok";
  if (lastCollectAt == null || now - lastCollectAt > MONITOR_CRAWL_ERROR_MS || errorSources.length === sources.length) {
    collectStatus = "error";
  } else if (
    now - lastCollectAt > MONITOR_CRAWL_WARN_MS ||
    errorSources.length > 0 ||
    silentSources.length > 0
  ) {
    collectStatus = "warn";
  }
  const collectWhen =
    lastCollectAt == null
      ? "Свежих постов и обходов ещё не было"
      : `Последний свежий пост или обход ${relativeAgo(now, lastCollectAt)}`;
  const collectProblems =
    brokenSources.length === 0 ? "Проблемных источников нет" : `Проблемных источников: ${brokenSources.length}`;
  const collectDetail = `${collectWhen}. ${collectProblems}.`;

  let rewriteStatus: HealthLevel = "ok";
  if (!llm.enabled) rewriteStatus = "error";
  else if (failed24h > 0 || stuck > 0) rewriteStatus = "error";
  else if (queued > 0) rewriteStatus = "warn";
  const rewriteBits = [
    llm.enabled ? "Редактура включена" : "Редактура выключена",
    `Сегодня переписано ${rewrittenToday}`,
    `В очереди ${queued}`,
  ];
  if (failed24h) rewriteBits.push(`Ошибок за сутки: ${failed24h}`);
  if (stuck) rewriteBits.push(`Зависли дольше часа: ${stuck}`);
  if (llm.lastError && failed24h === 0) rewriteBits.push(humanRewriteError(llm.lastError));
  const rewriteDetail = `${rewriteBits.join(". ")}.`;

  const cleaned = photos.counts.ok;
  const pending = photos.counts.pending;
  const photoFailed = photos.counts.failed;
  let photoStatus: HealthLevel = "ok";
  if (photoFailed > 0) photoStatus = "error";
  else if (!images?.cfEnabled || pending > 0) photoStatus = "warn";
  const photoBits = [
    images?.cfEnabled ? "Чистка включена" : "Чистка выключена",
    `Очищено ${cleaned}`,
    `Ждут ${pending}`,
    `С ошибкой ${photoFailed}`,
  ];
  const photoDetail = `${photoBits.join(". ")}. ${photoLastLine(images, now)}`;

  const attention: MonitorAttention[] = [];
  if (failed24h > 0) {
    attention.push({
      id: "posts-failed",
      title: "Невышедшие публикации с ошибкой",
      detail: `${failed24h} ${plural(failed24h, "материал", "материала", "материалов")} за последние сутки`,
      href: MONITOR_LINKS.notPublished,
      count: failed24h,
    });
  }
  const stuckQueued = rows.rows.filter((row) => {
    const view = viewOf(row);
    const waitedFrom = stamp(row.first_seen) ?? stamp(row.published_at);
    return view.status === "queued" && waitedFrom != null && waitedFrom <= stuckBefore;
  }).length;
  if (stuckQueued > 0) {
    attention.push({
      id: "posts-stuck",
      title: "Публикации зависли в очереди",
      detail: `${stuckQueued} ${plural(stuckQueued, "материал ждёт", "материала ждут", "материалов ждут")} редактуру дольше часа`,
      href: MONITOR_LINKS.queued,
      count: stuckQueued,
    });
  }
  if (photoFailed > 0) {
    attention.push({
      id: "photos-failed",
      title: "Фото с ошибкой чистки",
      detail: `${photoFailed} ${plural(photoFailed, "снимок", "снимка", "снимков")} в книжке фото`,
      href: MONITOR_LINKS.photosFailed,
      count: photoFailed,
    });
  }
  if (brokenSources.length > 0) {
    const names = brokenSources.map((source) => source.title).slice(0, 3).join(", ");
    const extra = brokenSources.length > 3 ? ` и ещё ${brokenSources.length - 3}` : "";
    attention.push({
      id: "sources-broken",
      title: "Источники требуют внимания",
      detail: `${names}${extra}`,
      href: MONITOR_LINKS.sources,
      count: brokenSources.length,
    });
  }

  const failures = [...reasons.values()].sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason, "ru"));
  const health: MonitorHealth[] = [
    {
      id: "collect",
      title: "Сбор новостей",
      status: collectStatus,
      label: healthLabel(collectStatus),
      detail: collectDetail,
    },
    {
      id: "rewrite",
      title: "Редактура DeepSeek",
      status: rewriteStatus,
      label: healthLabel(rewriteStatus),
      detail: rewriteDetail,
    },
    {
      id: "photos",
      title: "Чистка фото Cloudflare",
      status: photoStatus,
      label: healthLabel(photoStatus),
      detail: photoDetail,
    },
  ];

  return {
    health,
    attention,
    failures,
    sources,
    calm: attention.length === 0 && health.every((card) => card.status === "ok"),
    calmLine: CALM_LINE,
  };
}
