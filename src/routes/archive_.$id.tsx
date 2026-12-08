import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { IssueFrame } from "@/components/paper";
import { loadArchiveItem } from "@/lib/archive/pages";
import { withoutRepeatedHeadline } from "@/lib/city-feed";
import { loadCityPages } from "@/lib/city-pages";
import css from "../vypusk.css?raw";

export const Route = createFileRoute("/archive_/$id")({
  loader: async ({ params }) => {
    const [pages, data] = await Promise.all([
      loadCityPages(),
      loadArchiveItem({ data: { id: params.id } }),
    ]);
    return { pages, data };
  },
  component: ArchiveItemPage,
});

function eventLabel(date: string, time: string | null): string {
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

function canGoBack(): boolean {
  if (window.history.length <= 1) return false;
  try {
    return Boolean(document.referrer) && new URL(document.referrer).origin === location.origin;
  } catch {
    return false;
  }
}

function BackLink() {
  const [back, setBack] = useState(false);
  useEffect(() => {
    setBack(canGoBack());
  }, []);
  if (back) {
    return (
      <a
        className="back"
        href="/"
        onClick={(event) => {
          event.preventDefault();
          history.back();
        }}
      >
        ← Назад
      </a>
    );
  }
  return (
    <a className="back" href="/">
      ← Назад
    </a>
  );
}

function ArchiveItemPage() {
  const { pages, data } = Route.useLoaderData();
  const item = data.item;
  const shown = item ? withoutRepeatedHeadline(item.title, item.text) : "";
  const paragraphs = shown.split(/\n{2,}/).map((part) => part.trim()).filter(Boolean);
  return (
    <>
      <style>{css}</style>
      <IssueFrame pages={pages} archive={data.enabled} archiveCurrent homeHash={false}>
        <article className="pg story">
          <BackLink />
          {item ? (
            <>
              <p className="rub">
                {item.kicker}
                {item.when ? `, ${item.when}` : ""}
              </p>
              <h1>{item.title}</h1>
              {item.rewritten && item.lead ? <p className="lead">{item.lead}</p> : null}
              {item.image ? (
                <img
                  src={item.image}
                  alt=""
                  style={{
                    display: "block",
                    width: "100%",
                    maxHeight: 420,
                    objectFit: "cover",
                    border: "2px solid var(--i)",
                    margin: "0 0 16px",
                  }}
                />
              ) : null}
              <div className="body">
                {paragraphs.map((paragraph) => (
                  <p key={paragraph.slice(0, 80)}>{paragraph}</p>
                ))}
              </div>
              {item.address || item.venue || item.price || item.eventDate ? (
                <div className="box">
                  {item.eventDate ? (
                    <p>
                      <b>Дата: </b>
                      {eventLabel(item.eventDate, item.eventTime)}
                    </p>
                  ) : null}
                  {item.venue ? (
                    <p>
                      <b>Площадка: </b>
                      {item.venue}
                    </p>
                  ) : null}
                  {item.address ? (
                    <p>
                      <b>Адрес: </b>
                      {item.address}
                    </p>
                  ) : null}
                  {item.price ? (
                    <p>
                      <b>Цена: </b>
                      {item.price}
                    </p>
                  ) : null}
                </div>
              ) : null}
              {item.also ? <p className="mt">{item.also}</p> : null}
              {item.sourceUrl ? (
                <p className="mt">
                  <a href={item.sourceUrl} target="_blank" rel="noreferrer">
                    Источник: {item.sourceTitle || "оригинал"}
                  </a>
                </p>
              ) : null}
            </>
          ) : !data.enabled ? (
            <>
              <h1>Архив не подключён</h1>
              <p className="lead">Лента на главной работает как раньше.</p>
            </>
          ) : data.unavailable ? (
            <>
              <h1>Архив сейчас не открывается</h1>
              <p className="lead">Лента на главной работает как раньше.</p>
            </>
          ) : (
            <>
              <h1>Материал не найден</h1>
              <p className="lead">Этого сообщения в архиве нет.</p>
            </>
          )}
        </article>
      </IssueFrame>
    </>
  );
}
