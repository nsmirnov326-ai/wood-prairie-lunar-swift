import { classify, stem, stems } from "../geo/match.ts";
import { DEDUP, STOP_WORDS } from "./config.ts";

const STOP = new Set<string>();
for (const word of STOP_WORDS) {
  const folded = word.toLowerCase().replace(/ё/g, "е");
  STOP.add(folded);
  STOP.add(stem(folded));
}

const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F1E6}-\u{1F1FF}]/gu;

/** Нижний регистр, без эмодзи, ссылок, хештегов, пунктуации и лишних пробелов. */
export function normalizeText(text: string): string {
  let value = text.toLowerCase().replace(/ё/g, "е");
  value = value
    .replace(EMOJI, " ")
    .replace(/\u200D/g, "")
    .replace(/\uFE0F/g, "");
  value = value.replace(/https?:\/\/\S+/g, " ");
  value = value.replace(/(?:^|\s)t\.me\/\S+/g, " ");
  value = value.replace(/#[\p{L}\p{N}_]+/gu, " ");
  value = value.replace(/[^\p{L}\p{N}]+/gu, " ");
  return value.replace(/\s+/g, " ").trim();
}

export function hashText(text: string): string {
  const a = fnv(text, 0x811c9dc5);
  const b = fnv(text, 0x811c9dc5 ^ 0x9e3779b9);
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}

export function textKey(text: string): string {
  const normalized = normalizeText(text);
  if (!normalized) return "";
  return hashText(normalized);
}

function fnv(text: string, seed: number): number {
  let hash = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function wordCount(text: string): number {
  const normalized = normalizeText(text);
  if (!normalized) return 0;
  return normalized.split(" ").length;
}

/** Словесные шинглы. На короткой заметке берём пары или сами слова, иначе тройки. */
export function wordShingles(text: string, size = DEDUP.shingleSize): Set<string> {
  const words = normalizeText(text).split(" ").filter(Boolean);
  const set = new Set<string>();
  if (!words.length) return set;
  const k = words.length >= 10 ? size : words.length >= 4 ? 2 : 1;
  const width = Math.min(k, words.length);
  for (let i = 0; i <= words.length - width; i++) set.add(words.slice(i, i + width).join(" "));
  return set;
}

export function jaccard(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  const [small, large] = a.size < b.size ? [a, b] : [b, a];
  for (const value of small) if (large.has(value)) shared += 1;
  const union = a.size + b.size - shared;
  return union ? shared / union : 0;
}

/** Доля меньшего множества, которая входит в большее. Репост с шапкой почти не теряет оригинал. */
export function containment(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  const [small, large] = a.size < b.size ? [a, b] : [b, a];
  for (const value of small) if (large.has(value)) shared += 1;
  return shared / small.size;
}

export function contentTokens(text: string): string[] {
  const clean = text.replace(/https?:\/\/\S+/gi, " ").replace(/#[\p{L}\p{N}_]+/gu, " ");
  const out: string[] = [];
  for (const token of stems(clean)) {
    if (token.length < 3) continue;
    if (STOP.has(token)) continue;
    if (token.startsWith("красноармейск")) continue;
    out.push(token);
  }
  return out.slice(0, 200);
}

export function sharedTokenCount(a: readonly string[], b: readonly string[]): number {
  if (!a.length || !b.length) return 0;
  const right = new Set(b);
  const seen = new Set<string>();
  let count = 0;
  for (const token of a) {
    if (seen.has(token) || !right.has(token)) continue;
    seen.add(token);
    count += 1;
  }
  return count;
}

const NAME = /(?<![\p{L}])([А-ЯЁ][\p{L}-]{2,}(?:\s+[А-ЯЁ][\p{L}-]{2,}){1,3})/gu;
const ABBR = /(?<![\p{L}\p{N}])([А-ЯЁ]{3,6})(?![\p{L}\p{N}])/gu;

/** Места из геокодера, плюс имена и организации из заглавных цепочек. Город в список не входит. */
export function extractEntities(text: string): Set<string> {
  const found = new Set<string>();
  const geo = classify(text, { assume_local_source: false });
  for (const hit of geo.matches) {
    if (hit.category === "town_names" || hit.category === "exclusions") continue;
    if (hit.weight < 0) continue;
    found.add(`${hit.category}:${hit.entity}`);
  }
  for (const match of text.matchAll(NAME)) {
    const phrase = (match[1] ?? "").toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
    if (phrase) found.add(`name:${phrase}`);
  }
  for (const match of text.matchAll(ABBR)) {
    const word = (match[1] ?? "").toLowerCase().replace(/ё/g, "е");
    if (word && !STOP.has(word)) found.add(`abbr:${word}`);
  }
  return found;
}

/** Часы, календарные даты и небольшие числа (дома, цены). Годы не берём: они есть почти везде. */
export function extractNumbers(text: string): Set<string> {
  const found = new Set<string>();
  for (const match of text.matchAll(/\d{1,2}[:.]\d{2}/g)) {
    found.add(`t:${match[0].replace(".", ":")}`);
  }
  for (const match of text.matchAll(/\d{1,2}[./]\d{1,2}[./]\d{2,4}/g)) found.add(`d:${match[0]}`);
  for (const match of text.matchAll(/(?<![\d./])(\d{1,3})(?![\d./])/g)) {
    const value = Number(match[1]);
    if (value >= 1 && value <= 300) found.add(`n:${match[1]}`);
  }
  return found;
}

export function idfOf(docs: readonly (readonly string[])[]): Map<string, number> {
  const df = new Map<string, number>();
  for (const doc of docs) {
    for (const term of new Set(doc)) df.set(term, (df.get(term) ?? 0) + 1);
  }
  const total = docs.length || 1;
  const idf = new Map<string, number>();
  for (const [term, docsWithTerm] of df) {
    idf.set(term, Math.log((total + 1) / (docsWithTerm + 1)) + 1);
  }
  return idf;
}

export function cosine(
  a: readonly string[],
  b: readonly string[],
  idf: Map<string, number>,
): number {
  const left = weights(a, idf);
  const right = weights(b, idf);
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (const [term, weight] of left) {
    leftNorm += weight * weight;
    const other = right.get(term);
    if (other) dot += weight * other;
  }
  for (const weight of right.values()) rightNorm += weight * weight;
  if (!leftNorm || !rightNorm) return 0;
  return dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm));
}

function weights(tokens: readonly string[], idf: Map<string, number>): Map<string, number> {
  const tf = new Map<string, number>();
  for (const token of tokens) tf.set(token, (tf.get(token) ?? 0) + 1);
  const out = new Map<string, number>();
  for (const [token, count] of tf) {
    const rarity = idf.get(token) ?? Math.log(2) + 1;
    out.set(token, (1 + Math.log(count)) * rarity);
  }
  return out;
}

export function minutesOf(clock: string): number {
  const [hour, minute] = clock.split(":");
  return Number(hour) * 60 + Number(minute || 0);
}
