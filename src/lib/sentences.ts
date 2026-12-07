/**
 * Границы предложений в русских заметках.
 * Точка после сокращения (им., г., ул., д., стр.) или инициала (В. И.) — не конец фразы.
 */

const MULTI = new Set([
  "им",
  "ул",
  "стр",
  "корп",
  "кв",
  "пр",
  "просп",
  "пер",
  "наб",
  "пл",
  "обл",
  "руб",
  "коп",
  "тыс",
  "млн",
  "млрд",
  "см",
  "мм",
  "км",
  "кг",
  "др",
  "проч",
  "проф",
  "акад",
  "доц",
  "тел",
  "рис",
  "табл",
  "вып",
  "изд",
  "окр",
  "гор",
  "респ",
  "ст",
  "уч",
  "вл",
  "пом",
  "оф",
  "эт",
  "лит",
  "мкр",
  "мкрн",
  "пос",
  "дер",
  "сел",
  "бул",
  "бульв",
  "г-н",
  "г-жа",
  "тов",
  "пр-т",
  "р-н",
  "б-р",
  "пгт",
  "тд",
  "тп",
  "те",
  "тк",
  "тн",
  "ио",
  "нэ",
  "втч",
  "жд",
  "тч",
]);

/** Однобуквенные сокращения в нижнем регистре: г. ул. нет, но г. д. ш. с. — да. «я.» и «а.» сюда не входят. */
const SINGLE = new Set([
  "г",
  "д",
  "п",
  "о",
  "к",
  "н",
  "т",
  "с",
  "ш",
  "в",
  "и",
  "э",
  "р",
  "л",
  "м",
  "х",
  "у",
  "ж",
]);

function tokenBeforeDot(text: string, dotIndex: number): string {
  let end = dotIndex;
  while (end > 0 && text[end - 1] === ".") end--;
  let start = end;
  while (start > 0 && /[\p{L}\d.-]/u.test(text[start - 1]!)) start--;
  return text.slice(start, end).replace(/\./g, "");
}

function isAbbrevToken(raw: string): boolean {
  const compact = raw.replace(/\./g, "");
  if (!compact) return false;
  if (/^\p{L}$/u.test(compact)) {
    const initial = compact === compact.toUpperCase() && compact !== compact.toLowerCase();
    if (initial) return true;
    return SINGLE.has(compact.toLowerCase().replace(/ё/g, "е"));
  }
  return MULTI.has(compact.toLowerCase().replace(/ё/g, "е"));
}

/** Конец оборван на сокращении или инициале: «им.», «В. И.», «г.», «ул.». */
export function endsWithAbbrevOrInitial(text: string): boolean {
  const flat = text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[»"'”)\]]+$/u, "")
    .replace(/…+$/u, "")
    .trim();
  if (flat.endsWith(".")) return isAbbrevToken(tokenBeforeDot(flat, flat.length - 1));
  const hanging = flat.match(/(?:^|\s)(\p{L})$/u)?.[1];
  if (!hanging) return false;
  return hanging === hanging.toUpperCase() && hanging !== hanging.toLowerCase();
}

function isSentenceDot(text: string, dotIndex: number): boolean {
  return !isAbbrevToken(tokenBeforeDot(text, dotIndex));
}

/** Режет текст на предложения. Сокращения и инициалы не начинают новый кусок. */
export function splitSentences(text: string): string[] {
  const parts: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch !== "." && ch !== "!" && ch !== "?") continue;
    let end = i + 1;
    if (ch === ".") {
      while (end < text.length && text[end] === ".") end++;
    }
    const after = text.slice(end);
    if (after.length > 0 && !/^\s/u.test(after)) continue;
    if (ch === "." && !isSentenceDot(text, i)) {
      i = end - 1;
      continue;
    }
    const sentence = text.slice(start, end).trim();
    if (sentence) parts.push(sentence);
    const gap = after.match(/^\s+/u)?.[0].length ?? 0;
    start = end + gap;
    i = start - 1;
  }
  const tail = text.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}
