import { archiveSlug } from "./slug.ts";
export type TextPart = { text: string; mark: boolean };

export const RUBRICS: { id: string; label: string }[] = [
  { id: "", label: "Все рубрики" },
  { id: "news", label: "Новости" },
  { id: "zhkh", label: "ЖКХ" },
  { id: "transport", label: "Транспорт" },
  { id: "afisha", label: "Афиша" },
];

const RUBRIC_IDS = new Set(RUBRICS.map((item) => item.id));

export const MARK_START = "\u0001";
export const MARK_END = "\u0002";

export type ArchiveQuery = {
  page: number;
  rubric: string;
  month: string;
};

export function rubricKinds(rubric: string): string[] | null {
  if (rubric === "zhkh") return ["water", "power"];
  if (rubric === "transport") return ["road", "transport"];
  if (rubric === "news" || rubric === "afisha") return [rubric];
  return null;
}

export function parseArchiveQuery(input: unknown): ArchiveQuery {
  const body = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const pageRaw = Number(body.page);
  const page = Number.isFinite(pageRaw) ? Math.max(1, Math.min(500, Math.floor(pageRaw))) : 1;
  const rubric = typeof body.rubric === "string" && RUBRIC_IDS.has(body.rubric) ? body.rubric : "";
  const month =
    typeof body.month === "string" && /^\d{4}-\d{2}$/.test(body.month) ? body.month : "";
  return { page, rubric, month };
}

export function parseSearchQuery(input: unknown): string {
  const body = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const raw = typeof body.q === "string" ? body.q : typeof input === "string" ? input : "";
  return raw.replace(/\s+/g, " ").trim().slice(0, 120);
}

export function archiveHref(id: string, title?: string | null): string {
  return `/archive/${archiveSlug(id, title)}`;
}

export function archivePageHref(query: ArchiveQuery): string {
  const params = new URLSearchParams();
  if (query.page > 1) params.set("page", String(query.page));
  if (query.rubric) params.set("rubric", query.rubric);
  if (query.month) params.set("month", query.month);
  const qs = params.toString();
  return qs ? `/archive?${qs}` : "/archive";
}

export function monthLabel(ym: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(ym);
  if (!match) return ym;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1));
  const label = new Intl.DateTimeFormat("ru-RU", {
    timeZone: "UTC",
    month: "long",
    year: "numeric",
  }).format(date);
  return label.replace(/\s*г\.?$/, "");
}

export function headlineOptions(): string {
  return `StartSel=${MARK_START},StopSel=${MARK_END},MaxFragments=2,MaxWords=24,MinWords=4,ShortWord=2`;
}

export function splitMarks(value: string): TextPart[] {
  const parts: TextPart[] = [];
  let mark = false;
  let buf = "";
  const push = () => {
    if (!buf) return;
    parts.push({ text: buf, mark });
    buf = "";
  };
  for (const ch of value) {
    if (ch === MARK_START) {
      push();
      mark = true;
      continue;
    }
    if (ch === MARK_END) {
      push();
      mark = false;
      continue;
    }
    buf += ch;
  }
  push();
  return parts.length ? parts : [{ text: "", mark: false }];
}

export function markQuery(text: string, query: string): TextPart[] {
  const needle = query.trim().toLowerCase();
  if (!needle || !text) return [{ text, mark: false }];
  const at = text.toLowerCase().indexOf(needle);
  if (at < 0) return [{ text, mark: false }];
  const parts: TextPart[] = [];
  if (at > 0) parts.push({ text: text.slice(0, at), mark: false });
  parts.push({ text: text.slice(at, at + needle.length), mark: true });
  if (at + needle.length < text.length) parts.push({ text: text.slice(at + needle.length), mark: false });
  return parts;
}

const TERM = /[a-zа-яё0-9]+/gi;

/** Слова запроса: нижний регистр, «ё» как «е», короче трёх букв не ищем. */
export function searchTerms(query: string): string[] {
  const seen = new Set<string>();
  const terms: string[] = [];
  const source = query.toLowerCase().replace(/ё/g, "е");
  for (const match of source.matchAll(TERM)) {
    const term = (match[0] ?? "").replace(/ё/g, "е");
    if (term.length < 3 || seen.has(term)) continue;
    seen.add(term);
    terms.push(term);
  }
  return terms;
}

export type SearchPlan = {
  /** Каждый терм с :*, чтобы «Чкал» находило «Чкалова». */
  prefix: string;
  /** Короткие термы ищутся ещё и подстрокой. */
  likes: string[];
  /** Первые 4 буквы каждого достаточно длинного слова. Чужой текст их не содержит. */
  stems: string[];
};

export function searchPlan(query: string): SearchPlan {
  const terms = searchTerms(query);
  return {
    prefix: terms.map((term) => `${term}:*`).join(" & "),
    likes: terms.filter((term) => term.length <= 5).map((term) => `%${term}%`),
    stems: terms.filter((term) => term.length >= 4).map((term) => term.slice(0, 4)),
  };
}

export function hasMark(parts: TextPart[]): boolean {
  return parts.some((part) => part.mark && part.text.length > 0);
}

/** Подсветка части слова: «Чкалов» внутри «Чкалова». */
export function markLoose(text: string, query: string): TextPart[] {
  const exact = markQuery(text, query);
  if (hasMark(exact)) return clipParts(exact);
  const needle = query.trim().toLowerCase();
  const lower = text.toLowerCase();
  for (let len = needle.length - 1; len >= 3; len -= 1) {
    const at = lower.indexOf(needle.slice(0, len));
    if (at >= 0) return clipParts(markQuery(text, text.slice(at, at + len)));
  }
  const flat = text.replace(/\s+/g, " ").trim();
  return [{ text: flat.slice(0, 180), mark: false }];
}

export function clipParts(parts: TextPart[], radius = 90): TextPart[] {
  const index = parts.findIndex((part) => part.mark && part.text);
  if (index < 0) {
    const flat = parts
      .map((part) => part.text)
      .join("")
      .replace(/\s+/g, " ")
      .trim();
    return [{ text: flat.slice(0, radius * 2), mark: false }];
  }
  let before = "";
  for (let i = 0; i < index; i += 1) before += parts[i]?.text ?? "";
  let after = "";
  for (let i = index + 1; i < parts.length; i += 1) after += parts[i]?.text ?? "";
  const mark = parts[index]?.text ?? "";
  const head = before.slice(Math.max(0, before.length - radius));
  const tail = after.slice(0, radius);
  const clipped: TextPart[] = [];
  if (head) clipped.push({ text: `${before.length > radius ? "…" : ""}${head}`, mark: false });
  clipped.push({ text: mark, mark: true });
  if (tail) clipped.push({ text: `${tail}${after.length > radius ? "…" : ""}`, mark: false });
  return clipped;
}
