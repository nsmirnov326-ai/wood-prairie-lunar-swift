/**
 * Даты, числа и цены из ответа модели сверяем с исходным текстом.
 * Любое новое число или новый месяц — пересказ выбрасываем, на странице остаётся сырой текст.
 * Поля, которые достал regex (адреса, окна отключений, цены афиши), моделью не подменяются отдельно:
 * в сводку они не попадают из этого ответа вообще.
 *
 * Обрыв лида («ДК им. В. И.») и смена рубрики на афишу без будущей даты тоже отбраковываются.
 * Те же правила действуют на полный текст пересказа.
 * GUARD_VERSION 4 — полный текст и повтор тех, кого версия 3 пометила сбоем.
 * Пока нового ответа нет, чтение по-прежнему выбрасывает выдуманные числа, обрыв и чужую афишу.
 */

import { findDates, moscowYmd, ymdString } from "../extract/when.ts";
import { endsWithAbbrevOrInitial } from "../sentences.ts";
import type { LlmCategory } from "./results.ts";

/** 0 — старые записи. 1 — числа. 2 — обрыв и рубрики. 3 — полный текст. 4 — сбойные пачки версии 3 снова в очереди. */
export const GUARD_VERSION = 4;

const MONTHS: { re: RegExp; stem: string }[] = [
  { re: /январ\p{L}*/gu, stem: "январ" },
  { re: /феврал\p{L}*/gu, stem: "феврал" },
  { re: /марта|марте|март(?!\p{L})/gu, stem: "март" },
  { re: /апрел\p{L}*/gu, stem: "апрел" },
  { re: /мая|мае|май(?!\p{L})/gu, stem: "май" },
  { re: /июн\p{L}*/gu, stem: "июн" },
  { re: /июл\p{L}*/gu, stem: "июл" },
  { re: /август\p{L}*/gu, stem: "август" },
  { re: /сентябр\p{L}*/gu, stem: "сентябр" },
  { re: /октябр\p{L}*/gu, stem: "октябр" },
  { re: /ноябр\p{L}*/gu, stem: "ноябр" },
  { re: /декабр\p{L}*/gu, stem: "декабр" },
];

const WEEKDAYS: { re: RegExp; stem: string }[] = [
  { re: /понедельник\p{L}*/gu, stem: "понедельник" },
  { re: /вторник\p{L}*/gu, stem: "вторник" },
  { re: /сред[аыуеой]\p{L}*/gu, stem: "сред" },
  { re: /четверг\p{L}*/gu, stem: "четверг" },
  { re: /пятниц\p{L}*/gu, stem: "пятниц" },
  { re: /суббот\p{L}*/gu, stem: "суббот" },
  { re: /воскресень\p{L}*/gu, stem: "воскресень" },
];

function norm(text: string): string {
  return text.toLowerCase().replace(/ё/g, "е");
}

function atoms(text: string): Set<string> {
  const set = new Set<string>();
  for (const match of norm(text).matchAll(/\d+/g)) {
    const raw = match[0] ?? "";
    set.add(raw.replace(/^0+(?=\d)/, ""));
  }
  return set;
}

function stems(text: string, rules: { re: RegExp; stem: string }[]): Set<string> {
  const found = new Set<string>();
  const body = norm(text);
  for (const rule of rules) {
    rule.re.lastIndex = 0;
    if (rule.re.test(body)) found.add(rule.stem);
  }
  return found;
}

export function rewriteInventsFacts(source: string, rewrite: string): boolean {
  const known = atoms(source);
  for (const atom of atoms(rewrite)) {
    if (!known.has(atom)) return true;
  }
  const months = stems(source, MONTHS);
  for (const stem of stems(rewrite, MONTHS)) {
    if (!months.has(stem)) return true;
  }
  const days = stems(source, WEEKDAYS);
  for (const stem of stems(rewrite, WEEKDAYS)) {
    if (!days.has(stem)) return true;
  }
  return false;
}

function squash(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function endsLikeSentence(text: string): boolean {
  const flat = squash(text).replace(/[»"'”)\]]+$/u, "");
  return /[.!?]$/u.test(flat) && !endsWithAbbrevOrInitial(flat);
}

function factKeys(text: string): Set<string> {
  const body = text.replace(/https?:\/\/\S+/gi, " ");
  const keys = new Set<string>();
  for (const atom of atoms(body)) keys.add(`n:${atom}`);
  for (const stem of stems(body, MONTHS)) keys.add(`m:${stem}`);
  for (const stem of stems(body, WEEKDAYS)) keys.add(`d:${stem}`);
  return keys;
}

/** В пересказе не осталось большинства чисел, месяцев или дней недели источника. */
function dropsFacts(source: string, rewrite: string): boolean {
  const known = factKeys(source);
  if (known.size === 0) return false;
  const kept = factKeys(rewrite);
  let hit = 0;
  for (const key of known) if (kept.has(key)) hit++;
  return hit * 2 < known.size;
}

/**
 * Пересказ обрывается на полуслове.
 * Либо заканчивается сокращением или инициалом,
 * либо заметно короче источника, не дописан до точки и теряет факты.
 */
export function rewriteCutsOff(source: string, rewrite: string): boolean {
  const dst = squash(rewrite);
  const src = squash(source);
  if (!dst) return false;
  if (endsWithAbbrevOrInitial(dst)) return true;
  if (endsLikeSentence(dst)) return false;
  if (!src) return false;
  const muchShorter = dst.length < src.length * 0.6 && src.length - dst.length >= 20;
  if (!muchShorter) return false;
  return dropsFacts(src, dst);
}

/** Есть дата события не раньше сегодняшнего московского дня. Строка про продажу билетов не считается. */
export function hasUpcomingEventDate(text: string, postedAt: string, now: number): boolean {
  const today = moscowYmd(new Date(now).toISOString());
  if (!today) return false;
  const todayKey = ymdString(today.y, today.m, today.d);
  return findDates(text, postedAt, { skipMeta: true }).some((hit) => hit.date >= todayKey);
}

/**
 * Смену рубрики принимаем только если она согласована с датами из regex.
 * Будущая дата события — афиша допустима. Будущей даты нет — афиша недопустима.
 * ЖКХ, транспорт и новости между собой эта проверка не трогает.
 * Если смена не согласована, остаётся рубрика конвейера.
 */
export function categoryChangeAllowed(
  pipelineKind: string,
  modelCategory: LlmCategory,
  text: string,
  postedAt: string,
  now: number,
): boolean {
  const toAfisha = modelCategory === "афиша";
  const fromAfisha = pipelineKind === "afisha";
  if (toAfisha === fromAfisha) return true;
  const upcoming = hasUpcomingEventDate(text, postedAt, now);
  if (toAfisha) return upcoming;
  return !upcoming;
}

export function guardModelFields(
  source: { title: string; text: string; kind: string; at: string },
  model: { headline: string; lead: string; body?: string | null; category: LlmCategory },
  now: number,
): {
  headline: string | null;
  lead: string | null;
  body: string | null;
  category: LlmCategory | null;
  invented: boolean;
} {
  const body = (model.body ?? "").trim();
  const invented = rewriteInventsFacts(
    source.text,
    `${model.headline}\n${model.lead}\n${body}`,
  );
  const bodyOk = Boolean(body) && !invented && !rewriteCutsOff(source.text, body);
  return {
    invented,
    headline: invented || rewriteCutsOff(source.title, model.headline) ? null : model.headline,
    lead: invented || rewriteCutsOff(source.text, model.lead) ? null : model.lead,
    body: bodyOk ? body : null,
    category: categoryChangeAllowed(source.kind, model.category, source.text, source.at, now)
      ? model.category
      : null,
  };
}
