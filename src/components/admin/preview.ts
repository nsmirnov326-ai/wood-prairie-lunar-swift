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

const ZHKH: Record<string, string> = {
  water: "Вода",
  heat: "Тепло",
  power: "Свет",
  clean: "Уборка",
};

function eventLabel(date: string, time: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const day = match
    ? new Intl.DateTimeFormat("ru-RU", {
        timeZone: "UTC",
        day: "numeric",
        month: "long",
      }).format(new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))))
    : date;
  return [day, time].filter(Boolean).join(", ");
}

export function previewDocument(input: {
  title: string;
  lead: string;
  body: string;
  category: string;
  image: string | null;
  sourceTitle: string;
  manual: boolean;
  eventDate?: string;
  eventTime?: string;
  venue?: string;
  address?: string;
  price?: string;
  organizerUrl?: string;
  zhkhKind?: string;
  places?: string;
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
  const afisha =
    input.category === "afisha"
      ? `<div class="box">
          ${input.eventDate ? `<p><b>Дата: </b>${escapeHtml(eventLabel(input.eventDate, input.eventTime ?? ""))}</p>` : ""}
          ${input.venue ? `<p><b>Площадка: </b>${escapeHtml(input.venue)}</p>` : ""}
          ${input.address ? `<p><b>Адрес: </b>${escapeHtml(input.address)}</p>` : ""}
          ${input.price ? `<p><b>Цена: </b>${escapeHtml(input.price)}</p>` : ""}
        </div>`
      : "";
  const zhkh =
    input.category === "zhkh"
      ? `<div class="box">
          <p><b>Тип: </b>${escapeHtml(ZHKH[input.zhkhKind ?? ""] ?? "ЖКХ")}</p>
          ${input.places ? `<p><b>Улицы и адреса: </b>${escapeHtml(input.places)}</p>` : ""}
        </div>`
      : "";
  const source =
    input.category === "afisha" && input.organizerUrl
      ? `<p class="mt"><a href="${escapeHtml(input.organizerUrl)}">Подробности и регистрация — у организатора</a></p>`
      : `<p class="mt">${input.manual ? "Красноармейск Сегодня" : "По материалам открытых источников"}</p>`;
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><style>${css}
    body{padding:24px 20px 40px}
  </style></head><body>
    <article class="pg story">
      <p class="rub">${escapeHtml(KICKER[input.category] ?? "Новости")}</p>
      <h1>${escapeHtml(input.title || "Заголовок")}</h1>
      ${lead}
      ${photo}
      <div class="body">${paragraphs || "<p></p>"}</div>
      ${afisha}
      ${zhkh}
      ${source}
    </article>
  </body></html>`;
}
