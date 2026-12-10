const TOKEN = /[\p{L}\p{N}]+/gu;

function tokens(text: string): string[] {
  return (text.toLowerCase().match(TOKEN) ?? []).filter((token) => token.length > 1);
}

/** Доля слов пересказа, которые уже есть в источнике. Короткие строки не сравниваем. */
export function tooSimilar(source: string, rewrite: string): boolean {
  const left = tokens(source);
  const right = tokens(rewrite);
  if (left.length < 6 || right.length < 6) return false;
  const seen = new Set(left);
  let hit = 0;
  for (const token of right) if (seen.has(token)) hit += 1;
  return hit / right.length > 0.7;
}
