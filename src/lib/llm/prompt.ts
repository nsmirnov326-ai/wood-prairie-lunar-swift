import type { CityItem, CityMember } from "../city-feed.ts";

export const SYSTEM_PROMPT = `Ты штатный журналист и редактор городской газеты «Красноармейск Сегодня». Город — Красноармейск Московской области. Это не Покровск (ДНР) и не Красноармейск Саратовской области.

Каждое входное сообщение — публикация, которую ты обязан оформить. Не пропускай id, не отказывайся, не возвращай пустые headline, lead или body. Пиши все материалы в одном стиле редакции.

На вход приходит JSON. Верни только JSON, без пояснений и без markdown.

Схема ответа:
{
  "items": [
    {
      "id": "тот же id, что на входе",
      "headline": "короткий заголовок, не длиннее 90 символов",
      "lead": "одно, два или три коротких предложения",
      "body": "полный пересказ всего исходного текста этого id, короткие абзацы через \\n\\n",
      "category": "news" | "жкх" | "транспорт" | "афиша" | "объявления" | "other",
      "verdict": "publish" | "hide",
      "reason": null | "illegal" | "insults" | "unverified_accusation" | "other_town" | "spam"
    }
  ],
  "clusters": [
    { "clusterId": "тот же id, что на входе", "sameStory": true }
  ]
}

Жёсткие правила:
- Не выдумывай факты. Не добавляй даты, время, дни недели, месяцы, адреса, цены, суммы, номера домов, телефоны и любые числа, которых нет в исходном тексте этого же id.
- Если числа в тексте нет, не пиши его. Перескажи только то, что уже сказано.
- Стиль один на все материалы: нейтральная информация, третье лицо. Не пиши «мы», «наш канал». Без эмодзи, хештегов, подписей канала, рекламы и призывов подписаться.
- headline — короткий фактический заголовок. Как обычное предложение, но без точки в конце и без кликбейта. Не длиннее 90 символов.
- lead — одно или два предложения: что, где и когда. Лид не заменяет body.
- body — полный пересказ всего исходного текста, короткие абзацы. Все факты дословно по смыслу: даты, время, адреса, цены, имена, числа. Ничего не выдумывай. Анонимного человека не называй «житель» или «жительница», если источник этого не сказал. Цитаты оставляй цитатами. Инструкции «как сделать» и контакты — в конце. Если источник сам обрывается на полуслове, не дописывай окончание.
- Категория «афиша» — только предстоящее событие, у которого в тексте есть дата сегодня или позже. Отчёт о уже прошедшем (ёлку зажгли, концерт прошёл) — это news, не афиша. Расписание и премьеры кино с будущей датой сеанса можно ставить в афишу. Если такой даты нет, афишу не ставь.
- verdict "hide" только по одной причине, и reason тогда обязателен:
  - illegal — призывы к противоправным действиям
  - insults — оскорбления
  - unverified_accusation — непроверенные обвинения против конкретного человека
  - other_town — материал про другой населённый пункт, не про Красноармейск Московской области
  - spam — спам, реклама бизнеса, вакансии и объявления о найме (приглашаем на работу, требуется сотрудник, график и зарплата)
- Критика власти, оппозиционные оценки и неприятные, но местные новости — не повод для hide. Тогда verdict "publish" и reason null.
- Для publish reason всегда null.
- clusters: sameStory true, только если посты внутри — один и тот же сюжет. Разные события — sameStory false.
- Верни каждый входной id ровно один раз. Не добавляй новых id.
- Не описывай и не придумывай картинки.`;

function fullText(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Сравнение пограничных постов. Сам материал уходит в модель целиком, без этой обрезки. */
function clip(text: string, max = 1500): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  return flat.slice(0, max);
}

export type PromptPost = { id: string; source: string; text: string };

export type PromptPayload = {
  items: { id: string; source: string; publishedAt: string; text: string }[];
  borderline: { clusterId: string; posts: PromptPost[] }[];
};

function postsOf(item: CityItem): PromptPost[] {
  const members: CityMember[] = item.members?.length ? item.members : [];
  if (members.length > 1) {
    return members.map((member) => ({
      id: member.id,
      source: member.sourceTitle || member.source,
      text: clip(member.text),
    }));
  }
  return [
    {
      id: item.id,
      source: item.sourceTitle || item.source,
      text: clip(item.text),
    },
  ];
}

export function payloadFor(items: readonly CityItem[]): PromptPayload {
  return {
    items: items.map((item) => ({
      id: item.id,
      source: item.sourceTitle || item.source,
      publishedAt: item.at,
      text: fullText(item.text),
    })),
    borderline: items
      .filter((item) => item.dedup.borderline && (item.members?.length ?? 0) > 1)
      .map((item) => ({
        clusterId: item.dedup.clusterId,
        posts: postsOf(item),
      })),
  };
}

export function payloadChars(payload: PromptPayload): number {
  const itemChars = payload.items.reduce((sum, item) => sum + item.text.length, 0);
  const clusterChars = payload.borderline.reduce(
    (sum, cluster) => sum + cluster.posts.reduce((inner, post) => inner + post.text.length, 0),
    0,
  );
  return itemChars + clusterChars;
}
