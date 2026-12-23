import css from "../../vypusk.css?raw";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const KICKER: Record<string, string> = {
  news: "Новости",
  zhkh: "ЖКХ",
  transport: "Транспорт",
  afisha: "Афиша",
};

export function previewDocument(input: {
  title: string;
  lead: string;
  body: string;
  category: string;
  image: string | null;
  sourceTitle: string;
  manual: boolean;
}): string {
  const paragraphs = input.body
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => `<p>${escapeHtml(part)}</p>`)
    .join("");
  const photo = input.image
    ? `<span class="frame tall"><img src="${escapeHtml(input.image)}" alt=""></span>`
    : "";
  const lead = input.lead.trim() ? `<p class="lead">${escapeHtml(input.lead.trim())}</p>` : "";
  const source = input.manual ? "Красноармейск Сегодня" : "По материалам открытых источников";
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><style>${css}
    body{padding:24px 20px 40px}
  </style></head><body>
    <article class="pg story">
      <p class="rub">${escapeHtml(KICKER[input.category] ?? "Новости")}</p>
      <h1>${escapeHtml(input.title || "Заголовок")}</h1>
      ${lead}
      ${photo}
      <div class="body">${paragraphs || "<p></p>"}</div>
      <p class="mt">${escapeHtml(source)}</p>
    </article>
  </body></html>`;
}
