import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";

export const Route = createFileRoute("/admin/posts")({
  validateSearch: (search: Record<string, unknown>): { tab?: Tab } => ({
    tab: typeof search.tab === "string" ? tabFromSearch(search.tab) : undefined,
  }),
  component: PostsPage,
});

type Tab = "published" | "not_published" | "queued" | "all";

type Item = {
  id: string;
  title: string;
  category: string;
  sourceTitle: string;
  at: string | null;
  manual: boolean;
  image: string | null;
  status: Tab | "published";
  statusLabel: string;
  statusReason: string | null;
  statusTone: "live" | "wait" | "fail" | "hide";
  hiddenReason: string | null;
  photoLabel: string;
};

type Counts = { published: number; not_published: number; queued: number; all: number };

const LABEL: Record<string, string> = {
  news: "Новости",
  zhkh: "ЖКХ",
  transport: "Транспорт",
  afisha: "Афиша",
};

const TABS: { id: Tab; label: string }[] = [
  { id: "published", label: "Опубликовано на сайте" },
  { id: "not_published", label: "Не вышли на сайт" },
  { id: "queued", label: "В очереди" },
  { id: "all", label: "Все" },
];

function tabFromSearch(value: string | null): Tab {
  if (value === "not_published" || value === "queued" || value === "all") return value;
  return "published";
}

function PostsPage() {
  const [items, setItems] = useState<Item[]>([]);
  const [counts, setCounts] = useState<Counts>({ published: 0, not_published: 0, queued: 0, all: 0 });
  const [sources, setSources] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [source, setSource] = useState("");
  const tab = tabFromSearch(Route.useSearch().tab ?? null);
  const navigate = Route.useNavigate();
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState(false);
  const [busy, setBusy] = useState("");

  async function load(nextTab = tab) {
    const params = new URLSearchParams();
    params.set("tab", nextTab);
    if (q) params.set("q", q);
    if (category) params.set("category", category);
    if (source) params.set("source", source);
    const response = await fetch(`/api/admin/posts?${params}`);
    if (!response.ok) throw new Error("load");
    const data = (await response.json()) as { items?: Item[]; counts?: Counts; sources?: string[] };
    setItems(data.items ?? []);
    setCounts(data.counts ?? { published: 0, not_published: 0, queued: 0, all: 0 });
    if (data.sources?.length) setSources(data.sources);
  }

  useEffect(() => {
    void load().catch(() => {
      setNoteError(true);
      setNote("Список сейчас не открывается.");
    });
  }, [q, category, source, tab]);

  async function retry(id: string) {
    setBusy(id);
    setNote("");
    setNoteError(false);
    try {
      const response = await fetch("/api/admin/posts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "retry_llm", id }),
      });
      if (!response.ok) throw new Error("retry");
      await load();
    } catch {
      setNoteError(true);
      setNote("Повтор редактуры сейчас не запускается.");
    } finally {
      setBusy("");
    }
  }

  async function setVisibility(id: string, hidden: boolean) {
    setBusy(id);
    setNote("");
    setNoteError(false);
    try {
      const response = await fetch("/api/admin/posts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "visibility", id, hidden }),
      });
      if (!response.ok) throw new Error("visibility");
      await load();
    } catch {
      setNoteError(true);
      setNote(hidden ? "Скрыть публикацию сейчас не получилось." : "Вернуть публикацию на сайт сейчас не получилось.");
    } finally {
      setBusy("");
    }
  }

  async function runNow(id: string) {
    setBusy(id);
    setNote("");
    setNoteError(false);
    try {
      const response = await fetch("/api/admin/posts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "run_now", id }),
      });
      if (!response.ok) throw new Error("run_now");
      setNote("Запись отправлена в DeepSeek.");
      await load();
    } catch {
      setNoteError(true);
      setNote("Отправка в DeepSeek сейчас не запускается.");
    } finally {
      setBusy("");
    }
  }

  return (
    <>
      <div className="admin-head">
        <h1>Публикации</h1>
        <a className="admin-btn" href="/admin/new" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }}>
          Новая новость
        </a>
      </div>
      <div className="admin-tabs" role="tablist" aria-label="Статус публикаций">
        {TABS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            aria-selected={tab === entry.id}
            className={tab === entry.id ? "on" : undefined}
            onClick={() => {
              void navigate({ search: { tab: entry.id } });
            }}
          >
            {entry.label} · {counts[entry.id]}
          </button>
        ))}
      </div>
      <div className="admin-filters">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск по тексту" />
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">Все рубрики</option>
          <option value="news">Новости</option>
          <option value="zhkh">ЖКХ</option>
          <option value="transport">Транспорт</option>
          <option value="afisha">Афиша</option>
        </select>
        <select value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="">Все источники</option>
          <option value="manual">Ручные</option>
          {sources
            .filter((name) => name !== "Красноармейск Сегодня")
            .map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
        </select>
      </div>
      <div className="admin-table-wrap">
        <table className="admin-table admin-posts">
          <thead>
            <tr>
              <th></th>
              <th>Заголовок</th>
              <th>Рубрика</th>
              <th>Источник</th>
              <th>Дата</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr
                key={item.id}
                className={`admin-post-row tone-${item.statusTone}`}
                onClick={() => (location.href = `/admin/edit/${encodeURIComponent(item.id)}`)}
              >
                <td>{item.image ? <img className="admin-thumb" src={item.image} alt="" /> : <span className="admin-thumb" />}</td>
                <td>
                  <div className="admin-post-title">{item.title}</div>
                  <div className={`admin-post-status tone-${item.statusTone}`}>
                    <span className="admin-post-dot" aria-hidden="true">
                      ●
                    </span>
                    {item.statusLabel}
                    {item.statusReason ? <span className="admin-post-reason"> · {item.statusReason}</span> : null}
                  </div>
                  {item.status === "queued" ? (
                    <div className="admin-post-actions">
                      <button
                        className="admin-btn-ghost"
                        type="button"
                        disabled={busy === item.id}
                        onClick={(event) => {
                          event.stopPropagation();
                          void runNow(item.id);
                        }}
                      >
                        Отправить в DeepSeek
                      </button>
                      <a
                        href={`/admin/edit/${encodeURIComponent(item.id)}`}
                        onClick={(event) => event.stopPropagation()}
                      >
                        Открыть
                      </a>
                    </div>
                  ) : null}
                  {item.status === "published" ? (
                    <div className="admin-post-actions">
                      <button
                        className="admin-btn-ghost"
                        type="button"
                        disabled={busy === item.id}
                        onClick={(event) => {
                          event.stopPropagation();
                          void setVisibility(item.id, true);
                        }}
                      >
                        Скрыть временно
                      </button>
                    </div>
                  ) : null}
                  {item.hiddenReason === "admin" ? (
                    <div className="admin-post-actions">
                      <button
                        className="admin-btn-ghost"
                        type="button"
                        disabled={busy === item.id}
                        onClick={(event) => {
                          event.stopPropagation();
                          void setVisibility(item.id, false);
                        }}
                      >
                        Вернуть на сайт
                      </button>
                      <a
                        href={`/admin/edit/${encodeURIComponent(item.id)}`}
                        onClick={(event) => event.stopPropagation()}
                      >
                        Открыть в редакторе
                      </a>
                    </div>
                  ) : null}
                  {tab === "not_published" && item.status === "not_published" && item.hiddenReason !== "admin" ? (
                    <div className="admin-post-actions">
                      <button
                        className="admin-btn-ghost"
                        type="button"
                        disabled={busy === item.id}
                        onClick={(event) => {
                          event.stopPropagation();
                          void retry(item.id);
                        }}
                      >
                        Повторить редактуру
                      </button>
                      <a
                        href={`/admin/edit/${encodeURIComponent(item.id)}`}
                        onClick={(event) => event.stopPropagation()}
                      >
                        Открыть в редакторе
                      </a>
                    </div>
                  ) : null}
                </td>
                <td>{LABEL[item.category] ?? item.category}</td>
                <td>{item.manual ? "Ручная" : item.sourceTitle}</td>
                <td className="admin-muted">{item.at ? item.at.slice(0, 10) : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!items.length ? <p className="admin-note">Пока нет публикаций по этому фильтру.</p> : null}
      {note ? <p className={noteError ? "admin-error" : "admin-note"}>{note}</p> : null}
    </>
  );
}
