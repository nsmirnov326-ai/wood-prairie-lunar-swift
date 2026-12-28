const TOKEN = /[\p{L}\p{N}]+/gu;

function tokens(text: string): string[] {
  return (text.toLowerCase().replace(/ё/g, "е").match(TOKEN) ?? []).filter((token) => token.length > 1);
}

function ngrams(list: readonly string[], n: number): string[] {
  if (list.length < n) return [];
  const out: string[] = [];
  for (let i = 0; i <= list.length - n; i++) out.push(list.slice(i, i + n).join(" "));
  return out;
}

/** Самый длинный подряд скопированный кусок в словах. */
function longestRun(left: readonly string[], right: readonly string[]): number {
  let best = 0;
  let prev = new Array<number>(right.length + 1).fill(0);
  for (let i = 1; i <= left.length; i++) {
    const cur = new Array<number>(right.length + 1).fill(0);
    for (let j = 1; j <= right.length; j++) {
      if (left[i - 1] === right[j - 1]) {
        cur[j] = (prev[j - 1] ?? 0) + 1;
        if (cur[j]! > best) best = cur[j]!;
      }
    }
    prev = cur;
  }
  return best;
}

function ngramOverlap(source: readonly string[], rewrite: readonly string[], n: number): number {
  const right = ngrams(rewrite, n);
  if (!right.length) return 0;
  const seen = new Set(ngrams(source, n));
  let hit = 0;
  for (const gram of right) if (seen.has(gram)) hit += 1;
  return hit / right.length;
}

/**
 * Ловит дословную копию и лёгкую правку, а не обычный газетный пересказ.
 * Имена, площадки и даты в честном пересказе совпадают, порядок фраз — нет.
 */
export function tooSimilar(source: string, rewrite: string): boolean {
  const left = tokens(source);
  const right = tokens(rewrite);
  if (left.length < 6 || right.length < 6) return false;
  if (left.join(" ") === right.join(" ")) return true;

  const overlap4 = ngramOverlap(left, right, 4);
  const overlap5 = ngramOverlap(left, right, 5);
  if (overlap4 >= 0.55 || overlap5 >= 0.5) return true;

  const run = longestRun(left, right);
  if (run >= 18) return true;
  if (run >= 12 && run / right.length >= 0.55) return true;
  return false;
}

/** Заголовок почти совпадает с первой строкой источника. */
export function sameHeadline(sourceTitle: string, headline: string): boolean {
  const left = tokens(sourceTitle);
  const right = tokens(headline);
  if (!left.length || !right.length) return false;
  if (left.join(" ") === right.join(" ")) return true;
  const run = longestRun(left, right);
  const shorter = Math.min(left.length, right.length);
  if (shorter >= 4 && run >= shorter - 1 && Math.abs(left.length - right.length) <= 2) return true;
  if (shorter >= 6 && run / shorter >= 0.9) return true;
  return false;
}

export function sourceTitleLine(title: string, text: string): string {
  const named = title.trim();
  if (named) return named;
  return (text.split(/\n/)[0] ?? text).trim();
}
