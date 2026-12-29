const ABBR = new Set([
  "МФЦ",
  "ЖКХ",
  "ДК",
  "ГДК",
  "МЧС",
  "ГИБДД",
  "ТЦ",
  "ТСЖ",
  "ЖКУ",
  "ДПС",
  "МВД",
  "РЖД",
  "ДЮСШ",
  "СОШ",
  "РФ",
  "МО",
  "ТК",
  "НДС",
]);

const BOT: [RegExp, string][] = [
  [/в боте опубликовали/gi, "в социальных сетях сообщили"],
  [/из бота/gi, "из социальных сетей"],
  [/написали в бот/gi, "написали в социальных сетях"],
  [/в бот пришло/gi, "в социальных сетях появилось"],
  [/в боте/gi, "в социальных сетях"],
  [/в бот/gi, "в социальные сети"],
  [/бота/gi, "социальных сетей"],
  [/боту/gi, "социальным сетям"],
  [/ботом/gi, "социальными сетями"],
  [/боты/gi, "соцсети"],
  [/бот/gi, "соцсети"],
];

const DROP_SENTENCE =
  /порци\p{L}*.{0,48}настроен|предлагайте свои идеи|пишите в комментар|подписывай|наш канал|переходите по ссылке/iu;

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** Убирает ссылки, собаки и markdown-ссылки. */
export function stripLinks(input: string): string {
  return input
    .replace(/\[([^\]]+)\]\((?:https?:\/\/|t\.me\/)[^)]+\)/gi, "$1")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/(?:^|\s)t\.me\/\S+/gi, " ")
    .replace(/@[\w_]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeHeadline(input: string): string {
  let text = stripLinks(input).replace(/\p{Extended_Pictographic}/gu, "");
  text = text.replace(/[«»"“”„']/g, "");
  text = text.replace(/[!?…]+/g, "");
  text = text.replace(/\.+/g, "");
  text = text.replace(/\s+/g, " ").trim();
  if (!text) return "";
  return text
    .split(" ")
    .map((word, index) => {
      const letters = word.replace(/[^A-Za-zА-ЯЁа-яё]/g, "");
      const key = letters.toUpperCase();
      const caps = letters.length >= 2 && letters === key && letters !== letters.toLowerCase();
      if (caps && ABBR.has(key)) return word.replace(letters, key);
      if (index > 0 && letters.length === 1 && letters === key) return word.toLowerCase();
      if (caps) {
        const lower = word.toLowerCase();
        return index === 0 ? lower.charAt(0).toUpperCase() + lower.slice(1) : lower;
      }
      if (index === 0 && letters) return word.charAt(0).toUpperCase() + word.slice(1);
      return word;
    })
    .join(" ");
}

export function cleanLead(input: string): string {
  return stripLinks(input).replace(/\s+/g, " ").trim();
}

const LIST_LINE = /^(?:[•·●▪▸►—–-]|\d{1,2}[.)])\s+/;

function cleanLine(line: string): string {
  const trimmed = line.replace(/[ \t]+/g, " ").trim();
  if (!trimmed) return "";
  if (LIST_LINE.test(trimmed)) {
    if (DROP_SENTENCE.test(trimmed) || /\bбот/i.test(trimmed)) return "";
    return trimmed.replace(/^[•·●▪▸►—–-]\s+/, "• ");
  }
  const kept = trimmed
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter((sentence) => sentence && !DROP_SENTENCE.test(sentence) && !/\bбот/i.test(sentence));
  return kept.join(" ");
}

/** Убирает «бот» и рекламные фразы, сохраняя абзацы и перечисления с новой строки. */
export function polishBody(body: string, lead = ""): string {
  let text = body.replace(/\r\n/g, "\n");
  for (const [rule, next] of BOT) text = text.replace(rule, next);

  const flatLead = lead.replace(/\s+/g, " ").trim().toLowerCase();
  let leadChecked = false;
  const paragraphs: string[] = [];

  for (const rawBlock of text.split(/\n{2,}/)) {
    const outLines: string[] = [];
    for (const rawLine of rawBlock.split("\n")) {
      let cleaned = cleanLine(rawLine);
      if (!cleaned) continue;
      if (!leadChecked && flatLead) {
        leadChecked = true;
        const low = cleaned.toLowerCase();
        if (low === flatLead) continue;
        if (low.startsWith(flatLead)) {
          cleaned = cleaned.slice(lead.trim().length).replace(/^[\s.!?—–-]+/, "").trim();
          if (!cleaned) continue;
        }
      }
      outLines.push(cleaned);
    }
    if (outLines.length) paragraphs.push(outLines.join("\n"));
  }

  return paragraphs.join("\n\n").trim();
}
