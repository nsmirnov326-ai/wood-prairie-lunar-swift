/**
 * Дешёвый отсев вакансий и рекламы до модели.
 * Городские новости со словом «работа» или «акция памяти» не должны попадать.
 */
const COMMERCIAL = [
  /приглаша\p{L}*\s+на\s+работу/iu,
  /\bваканси/iu,
  /\bтребу(?:ется|ются|ем|емся)\b/iu,
  /заработн\p{L}*\s+плат/iu,
  /график\s+работы/iu,
  /оформлени\p{L}*\s+по\s+тк/iu,
  /запись\s+по\s+телефон/iu,
  /\bскидк\p{L}{0,3}\s+\d/iu,
  /\bакци[яи]\b[^.]{0,48}(?:скид|цен|руб|%|процент)/iu,
  /промокод|\berid\b|\bреклама\b/iu,
];

const JUNK =
  /подписыва|подпишит|предложить новость|наш бот|бот\s*[:@]|@\w*bot\b|вступай|присоединяй|наш канал|розыгрыш|разыгрыва|конкурс\s+для\s+подписчик|сводка из лент|повторы сняты/iu;

function junkFragment(text: string): boolean {
  if (JUNK.test(text)) return true;
  const link = /t\.me\/|vk\.com\/|max\.ru\//iu.test(text);
  const call = /подпис|канал|бот|вступ|розыгрыш/iu.test(text);
  if (link && (call || text.trim().length < 80)) return true;
  return /^@[\w_]+$/i.test(text.trim());
}

/** Убирает хвосты «подпишитесь», подпись канала и ссылку на бота. Новость в том же абзаце остаётся. */
export function stripPromoTails(text: string): string {
  const blocks = text.replace(/\r\n/g, "\n").split(/\n{2,}/);
  const kept = blocks
    .map((block) =>
      block
        .split("\n")
        .map((line) =>
          line
            .split(/(?<=[.!?])\s+/)
            .filter((sentence) => sentence.trim() && !junkFragment(sentence))
            .join(" "),
        )
        .filter((line) => line.trim() && !junkFragment(line))
        .join("\n")
        .trim(),
    )
    .filter(Boolean);
  return kept.join("\n\n").trim();
}

export function isCommercialAd(text: string): boolean {
  return COMMERCIAL.some((rule) => rule.test(text));
}

/** Пост целиком про бота, подписку, розыгрыш или рекламу. Новость с таким хвостом не прячется. */
export function isHiddenPromo(text: string): boolean {
  if (isCommercialAd(text)) return true;
  const left = stripPromoTails(text).replace(/\s/g, "").length;
  return left < 40 && JUNK.test(text);
}
