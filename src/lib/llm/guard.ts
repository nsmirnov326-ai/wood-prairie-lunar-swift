/**
 * Даты, числа и цены из ответа модели сверяем с исходным текстом.
 * Любое новое число или новый месяц — пересказ выбрасываем, на странице остаётся сырой текст.
 * Поля, которые достал regex (адреса, окна отключений, цены афиши), моделью не подменяются отдельно:
 * в сводку они не попадают из этого ответа вообще.
 */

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
