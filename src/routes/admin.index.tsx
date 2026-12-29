import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";

export const Route = createFileRoute("/admin/")({
  component: SummaryPage,
});

type Rubric = "news" | "afisha" | "zhkh" | "transport";

type Recent = {
  id: string;
  title: string;
  category: Rubric;
  sourceTitle: string;
  at: string | null;
  statusLabel: string;
  statusReason: string | null;
  statusTone: "live" | "wait" | "fail" | "hide";
  href: string;
};

type CitySlot = {
  title: string;
  state: "yes" | "no" | "unknown";
  line: string;
  lines: string[];
};

type Summary = {
  day: string;
  publishedToday: { total: number; news: number; afisha: number; zhkh: number; transport: number; href: string };
  queued: { posts: number; photos: number; href: string; photosHref: string };
  notPublished: { total: number; href: string };
  errors24h: { posts: number; photos: number; postsHref: string; photosHref: string };
  recent: Recent[];
  city: { updatedAt: string | null; empty: boolean; slots: CitySlot[] };
  links: { allPosts: string };
};

const LABEL: Record<Rubric, string> = {
  news: "Новости",
  zhkh: "ЖКХ",
  transport: "Транспорт",
  afisha: "Афиша",
};

function formatDay(value: string): string {
  const date = new Date(`${value}T12:00:00+03:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("ru-RU", { day: "numeric", month: "long", timeZone: "Europe/Moscow" });
}

function formatWhen(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("ru-RU", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Moscow",
  });
}

function SummaryPage() {
  const [data, setData] = useState<Summary | null>(null);
  const [note, setNote] = useState("");

  useEffect(() => {
    void fetch("/api/admin/summary")
      .then(async (response) => {
        if (!response.ok) throw new Error("load");
        return (await response.json()) as Summary;
      })
      .then(setData)
      .catch(() => setNote("Сводка сейчас не открывается."));
  }, []);

  if (!data) {
    return (
      <>
        <div className="admin-head">
          <h1>Сводка</h1>
        </div>
        <p className="admin-note">{note || "Собираем сводку дня…"}</p>
      </>
    );
  }

  const publishedBits = [
    `Новости ${data.publishedToday.news}`,
    `Афиша ${data.publishedToday.afisha}`,
    `ЖКХ ${data.publishedToday.zhkh}`,
  ];
  if (data.publishedToday.transport) publishedBits.push(`Транспорт ${data.publishedToday.transport}`);

  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Сводка</h1>
          <p className="admin-muted admin-summary-day">{formatDay(data.day)} · по Москве</p>
        </div>
      </div>

      <div className="admin-summary-cards">
        <a className="admin-summary-card" href={data.publishedToday.href}>
          <span className="admin-summary-kicker">Опубликовано сегодня</span>
          <strong>{data.publishedToday.total}</strong>
          <span className="admin-muted">{publishedBits.join(" · ")}</span>
        </a>
        <div className="admin-summary-card">
          <a className="admin-summary-card-main" href={data.queued.href}>
            <span className="admin-summary-kicker">В очереди</span>
            <strong>{data.queued.posts + data.queued.photos}</strong>
            <span className="admin-muted">
              {data.queued.posts} ждут редактуры
              <br />
              {data.queued.photos} фото ждут чистки
            </span>
          </a>
          <a className="admin-summary-more" href={data.queued.photosHref}>
            Книжка фото →
          </a>
        </div>
        <a className="admin-summary-card" href={data.notPublished.href}>
          <span className="admin-summary-kicker">Не вышли / скрыто</span>
          <strong>{data.notPublished.total}</strong>
          <span className="admin-muted">Отклонены, скрыты или с ошибкой</span>
        </a>
        <div className="admin-summary-card">
          <span className="admin-summary-kicker">Ошибки за 24 ч</span>
          <strong>{data.errors24h.posts + data.errors24h.photos}</strong>
          <span className="admin-summary-split">
            <a href={data.errors24h.postsHref}>{data.errors24h.posts} материалов</a>
            <a href={data.errors24h.photosHref}>{data.errors24h.photos} фото</a>
          </span>
        </div>
      </div>

      <section className="admin-summary-city">
        <div className="admin-head">
          <h2>Сейчас в городе</h2>
          <a className="admin-summary-more" href="/admin/status">
            Управлять →
          </a>
        </div>
        {data.city.updatedAt ? <p className="admin-muted">Обновлено {formatWhen(data.city.updatedAt)}</p> : null}
        {data.city.empty ? (
          <p className="admin-note">Сейчас на сайте нет свежих сообщений о воде, свете и дорогах.</p>
        ) : (
          <div className="admin-summary-slots">
            {data.city.slots.map((slot) => (
              <div key={slot.title} className={`admin-summary-slot ${slot.state === "yes" ? "on" : ""}`}>
                <b>{slot.title}</b>
                {slot.lines.length ? (
                  <ul>
                    {slot.lines.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                ) : (
                  <p>{slot.line}</p>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="admin-summary-recent">
        <div className="admin-head">
          <h2>Последние публикации</h2>
          <a className="admin-summary-more" href={data.links.allPosts}>
            Все публикации →
          </a>
        </div>
        {data.recent.length ? (
          <div className="admin-table-wrap">
            <table className="admin-table admin-posts admin-summary-table">
              <thead>
                <tr>
                  <th>Заголовок</th>
                  <th className="admin-summary-col">Рубрика</th>
                  <th className="admin-summary-col">Источник</th>
                  <th className="admin-summary-col">Время</th>
                </tr>
              </thead>
              <tbody>
                {data.recent.map((item) => (
                  <tr
                    key={item.id}
                    className={`admin-post-row tone-${item.statusTone}`}
                    onClick={() => (location.href = item.href)}
                  >
                    <td>
                      <div className="admin-post-title">{item.title}</div>
                      <div className={`admin-post-status tone-${item.statusTone}`}>
                        <span className="admin-post-dot" aria-hidden="true">
                          ●
                        </span>
                        {item.statusLabel}
                        {item.statusReason ? <span className="admin-post-reason"> · {item.statusReason}</span> : null}
                      </div>
                      <div className="admin-summary-meta">
                        {LABEL[item.category] ?? item.category}
                        {item.sourceTitle ? ` · ${item.sourceTitle}` : ""}
                        {item.at ? ` · ${formatWhen(item.at)}` : ""}
                      </div>
                    </td>
                    <td className="admin-summary-col">{LABEL[item.category] ?? item.category}</td>
                    <td className="admin-summary-col">{item.sourceTitle}</td>
                    <td className="admin-muted admin-summary-col">{formatWhen(item.at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="admin-note">Пока нет публикаций.</p>
        )}
      </section>
      {note ? <p className="admin-error">{note}</p> : null}
    </>
  );
}
