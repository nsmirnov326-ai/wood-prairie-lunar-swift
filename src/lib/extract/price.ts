/**
 * Цена афиши берётся только из текста источника, регулярками.
 * Модель её не заполняет: в карточке остаётся эта строка или пусто.
 *
 * Одна сумма → «350 ₽». Несколько или вилка → «от 900 до 1300 ₽».
 * «от 500» без потолка → «от 500 ₽». Бесплатный вход и 0 ₽ → «Бесплатно».
 * Даты, часы, телефоны, возраст (6+), адреса и годы сюда не попадают.
 */

const FREE_RE =
  /вход\s+свободн|вход\s+без\s+билет|вход\s+бесплатн|бесплатн\w*\s+вход|бесплатн\w*\s+посещен|(?<![\p{L}])бесплатно(?![\p{L}])/iu;

const PUSHKIN_RE = /пушкинск[\p{L}]*\s+карт/iu;

const MONTH =
  "январ\\w+|феврал\\w+|март\\w+|апрел\\w+|ма[йя]\\w*|июн\\w+|июл\\w+|август\\w+|сентябр\\w+|октябр\\w+|ноябр\\w+|декабр\\w+";

const CURRENCY = String.raw`руб(?:\.|лей|ля)?|₽`;

function blankMatches(text: string, pattern: RegExp): string {
  return text.replace(pattern, (chunk) => " ".repeat(chunk.length));
}

/** Вырезает то, что легко принять за цену, оставляя длину строки. */
export function maskNonPrices(text: string): string {
  let masked = text;
  masked = blankMatches(masked, /https?:\/\/\S+/gi);
  masked = blankMatches(masked, /(?:\+7|8)[-\s()]*(?:\d[-\s()]*){9,}\d/g);
  masked = blankMatches(masked, /\(\d{3,5}\)[-\s]*\d{2,3}[-\s]*\d{2}[-\s]*\d{2}/g);
  masked = blankMatches(masked, /\b\d{1,2}[:.]\d{2}(?:\s*[-–—]\s*\d{1,2}[:.]\d{2})?/g);
  masked = blankMatches(masked, /\b\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?\b/g);
  masked = blankMatches(
    masked,
    new RegExp(String.raw`\b\d{1,2}(?:-?(?:го|е|ое))?\s+(?:${MONTH})`, "gi"),
  );
  masked = blankMatches(masked, /\b\d{1,2}\s*\+/g);
  masked = blankMatches(masked, new RegExp(String.raw`\b(?:19|20)\d{2}\b(?!\s*(?:${CURRENCY}))`, "gi"));
  masked = blankMatches(masked, /\b\d{1,6}\s*(?:кв\.?\s*м|м²|кг|шт)\b/gi);
  masked = blankMatches(
    masked,
    /\b(?:д|дом|корп|корпус|кв|квартир\w*|стр|строен\w*|владен\w*)\.?\s*№?\s*\d{1,4}[а-яa-z]?/gi,
  );
  masked = blankMatches(masked, /№\s*\d{1,4}/g);
  masked = blankMatches(
    masked,
    /(?:улиц\w+|проспект\w*|пр-т|переул\w+|бульвар\w*|шоссе|площад\w+|микрорайон\w*|мкр\.?)\s+[^,\n]{0,48}?,\s*\d{1,4}[а-яa-z]?/gi,
  );
  return masked;
}

function parseAmount(raw: string): number | null {
  const digits = raw.replace(/[^\d]/g, "");
  if (!digits || digits.length > 5) return null;
  const amount = Number(digits);
  if (!Number.isInteger(amount) || amount > 99_999) return null;
  return amount;
}

function grouped(amount: number): string {
  const digits = String(amount);
  return amount >= 10_000 ? digits.replace(/\B(?=(\d{3})+(?!\d))/g, " ") : digits;
}

function rubles(amount: number): string {
  return `${grouped(amount)} ₽`;
}

function withPushkin(text: string, price: string): string {
  if (!PUSHKIN_RE.test(text) || /пушкинск[\p{L}]*\s+карт/iu.test(price)) return price;
  return `${price}, Пушкинская карта`;
}

/**
 * Строка для карточки афиши. Повторный вызов на уже собранной строке
 * даёт ту же строку: так старый кэш («1300-1200-1000-900», «500 руб.»)
 * показывается в том же виде, что и свежий разбор.
 */
export function formatTicketPrice(text: string | null | undefined): string | null {
  if (!text?.trim()) return null;
  const masked = maskNonPrices(text);
  const amounts = new Set<number>();
  let fromFloor: number | null = null;

  const labeled = new RegExp(
    String.raw`(?:цен[аы]|стоимость)\s*[:\-–—]?\s*((?:\d{2,5}\s*[-–—/]\s*){0,6}\d{2,5})`,
    "gi",
  );
  for (const match of masked.matchAll(labeled)) {
    for (const piece of (match[1] ?? "").matchAll(/\d{2,5}/g)) {
      const amount = parseAmount(piece[0]);
      if (amount !== null && amount >= 50) amounts.add(amount);
    }
  }

  const currency = new RegExp(
    String.raw`(\d{1,3}(?:[ \u00a0]\d{3})+|\d{1,5})\s*(?:${CURRENCY})`,
    "gi",
  );
  for (const match of masked.matchAll(currency)) {
    const amount = parseAmount(match[1] ?? "");
    if (amount !== null) amounts.add(amount);
  }

  const fromTo = new RegExp(
    String.raw`(?:^|[^\p{L}\p{N}])от\s+(\d{1,3}(?:[ \u00a0]\d{3})+|\d{1,5})(\s*(?:${CURRENCY}))?(?:\s+до\s+(\d{1,3}(?:[ \u00a0]\d{3})+|\d{1,5})(\s*(?:${CURRENCY}))?)?`,
    "giu",
  );
  for (const match of masked.matchAll(fromTo)) {
    const after = masked.slice((match.index ?? 0) + match[0].length, (match.index ?? 0) + match[0].length + 16);
    if (/^\s*(?:лет|года|год\b|час)/iu.test(after)) continue;
    const low = parseAmount(match[1] ?? "");
    const high = match[3] ? parseAmount(match[3]) : null;
    const hasCurrency = Boolean(match[2] || match[4]);
    if (low === null) continue;
    if (!hasCurrency && low < 50 && (high === null || high < 50)) continue;
    if (high === null) {
      if (low === 0 || low >= 50 || hasCurrency) fromFloor = fromFloor === null ? low : Math.min(fromFloor, low);
      if (low > 0) amounts.add(low);
      continue;
    }
    if (low > 0) amounts.add(low);
    if (high > 0) amounts.add(high);
  }

  const tickets = /билет\w{0,8}\s*[:\-–—]?\s*((?:\d{2,5}\s*[-–—]\s*){0,5}\d{2,5})/gi;
  for (const match of masked.matchAll(tickets)) {
    for (const piece of (match[1] ?? "").matchAll(/\d{2,5}/g)) {
      const amount = parseAmount(piece[0]);
      if (amount !== null && amount >= 50) amounts.add(amount);
    }
  }

  const dashes = /\b(\d{2,5}(?:\s*[-–—]\s*\d{2,5}){1,6})\b/g;
  for (const match of masked.matchAll(dashes)) {
    const parts = [...(match[1] ?? "").matchAll(/\d{2,5}/g)]
      .map((piece) => parseAmount(piece[0]))
      .filter((amount): amount is number => amount !== null && amount >= 50);
    if (parts.length < 2) continue;
    for (const amount of parts) amounts.add(amount);
  }

  const positive = [...amounts].filter((amount) => amount > 0).sort((a, b) => a - b);
  const free = FREE_RE.test(text) || amounts.has(0) || fromFloor === 0;
  if (!positive.length) return free ? withPushkin(text, "Бесплатно") : null;

  let price: string;
  if (positive.length === 1) {
    const only = positive[0]!;
    price = fromFloor === only ? `от ${rubles(only)}` : rubles(only);
  } else {
    price = `от ${grouped(positive[0]!)} до ${grouped(positive[positive.length - 1]!)} ₽`;
  }
  return withPushkin(text, price);
}
