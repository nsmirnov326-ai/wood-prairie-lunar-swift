import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";

export const Route = createFileRoute("/admin/monitoring")({
  component: MonitoringPage,
});

type Health = {
  id: string;
  title: string;
  status: "ok" | "warn" | "error";
  label: string;
  detail: string;
};

type Attention = {
  id: string;
  title: string;
  detail: string;
  href: string;
  count: number;
};

type Failure = {
  reason: string;
  count: number;
  kind: "publication" | "photo";
};

type Source = {
  id: string;
  title: string;
  lastPostLabel: string;
  published24h: number;
  status: "ok" | "silent" | "error";
  statusLabel: string;
};

type Monitoring = {
  health: Health[];
  attention: Attention[];
  failures: Failure[];
  sources: Source[];
  calm: boolean;
  calmLine: string;
};

function MonitoringPage() {
  const [data, setData] = useState<Monitoring | null>(null);
  const [note, setNote] = useState("");

  useEffect(() => {
    void fetch("/api/admin/monitoring")
      .then(async (response) => {
        if (!response.ok) throw new Error("load");
        return (await response.json()) as Monitoring;
      })
      .then(setData)
      .catch(() => setNote("Мониторинг сейчас не открывается."));
  }, []);

  if (!data) {
    return (
      <>
        <div className="admin-head">
          <h1>Мониторинг</h1>
        </div>
        <p className="admin-note">{note || "Смотрим, как работает редакция…"}</p>
      </>
    );
  }

  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Мониторинг</h1>
          <p className="admin-muted admin-summary-day">Сбор, редактура и чистка фото · по Москве</p>
        </div>
      </div>

      <div className="admin-monitor-cards">
        {data.health.map((card) => (
          <article key={card.id} className={`admin-monitor-card tone-${card.status}`}>
            <span className="admin-summary-kicker">{card.title}</span>
            <strong>{card.label}</strong>
            <span className="admin-muted">{card.detail}</span>
          </article>
        ))}
      </div>

      <section className="admin-monitor-block">
        <div className="admin-head">
          <h2>Требует внимания</h2>
        </div>
        {data.attention.length ? (
          <div className="admin-monitor-attention">
            {data.attention.map((item) => (
              <a key={item.id} className="admin-monitor-attention-row" href={item.href}>
                <span>
                  <b>{item.title}</b>
                  <span className="admin-muted">{item.detail}</span>
                </span>
                <span className="admin-monitor-count">{item.count}</span>
              </a>
            ))}
          </div>
        ) : (
          <p className="admin-monitor-calm">{data.calmLine}</p>
        )}
        {data.failures.length ? (
          <div className="admin-monitor-failures">
            <h3>Почему случались сбои за сутки</h3>
            <ul>
              {data.failures.map((item) => (
                <li key={`${item.kind}:${item.reason}`}>
                  <span>{item.reason}</span>
                  <b>{item.count}</b>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      <section className="admin-monitor-block" id="istochniki">
        <div className="admin-head">
          <h2>Источники</h2>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table admin-monitor-table">
            <thead>
              <tr>
                <th>Источник</th>
                <th>Последний пост</th>
                <th>На сайте за сутки</th>
                <th>Доступность</th>
              </tr>
            </thead>
            <tbody>
              {data.sources.map((source) => (
                <tr key={source.id} className={`tone-${source.status}`}>
                  <td>{source.title}</td>
                  <td className="admin-muted">
                    <small>Последний пост</small>
                    {source.lastPostLabel}
                  </td>
                  <td>
                    <small>На сайте за сутки</small>
                    {source.published24h}
                  </td>
                  <td>
                    <small>Доступность</small>
                    <span className={`admin-monitor-status tone-${source.status}`}>{source.statusLabel}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {note ? <p className="admin-error">{note}</p> : null}
    </>
  );
}
