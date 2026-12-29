import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { formatMoscowCleanedAt } from "@/lib/photos/persist";

export const Route = createFileRoute("/admin/photos")({
  validateSearch: (search: Record<string, unknown>): { tab?: Tab } => ({
    tab: typeof search.tab === "string" ? tabFromSearch(search.tab) : undefined,
  }),
  component: PhotosPage,
});

type Tab = "all" | "pending" | "ok" | "failed" | "original";

type Item = {
  id: string;
  title: string;
  source: string;
  sourceTitle: string;
  at: string | null;
  state: string;
  attempts: number;
  show: "clean" | "original";
  error: string | null;
  hasOriginal: boolean;
  hasClean: boolean;
  originalThumb: string | null;
  cleanThumb: string | null;
  cleanedAt: string | null;
  cleanNote: string | null;
};

type Counts = { all: number; pending: number; ok: number; failed: number; original: number };

const TABS: { id: Tab; label: string }[] = [
  { id: "all", label: "Все" },
  { id: "pending", label: "Ожидают" },
  { id: "ok", label: "Очищено" },
  { id: "failed", label: "Ошибки" },
  { id: "original", label: "Оригинал" },
];

const STATE_LABEL: Record<string, string> = {
  pending: "Ожидает",
  ok: "Обработано",
  failed: "Ошибка",
  none: "Без чистки",
};

function formatDate(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
}

function tabFromSearch(value: string | null): Tab {
  if (value === "pending" || value === "ok" || value === "failed" || value === "original") return value;
  return "all";
}

function PhotosPage() {
  const [items, setItems] = useState<Item[]>([]);
  const [counts, setCounts] = useState<Counts>({ all: 0, pending: 0, ok: 0, failed: 0, original: 0 });
  const tab = tabFromSearch(Route.useSearch().tab ?? null);
  const navigate = Route.useNavigate();
  const [q, setQ] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState<Item | null>(null);
  const [zoom, setZoom] = useState<"original" | "clean" | null>(null);

  async function load(nextTab = tab, nextQ = q) {
    const params = new URLSearchParams();
    if (nextTab !== "all") params.set("tab", nextTab);
    if (nextQ.trim()) params.set("q", nextQ.trim());
    const response = await fetch(`/api/admin/photos?${params}`);
    if (!response.ok) throw new Error("load");
    const data = (await response.json()) as { items?: Item[]; counts?: Counts };
    setItems(data.items ?? []);
    setCounts(data.counts ?? { all: 0, pending: 0, ok: 0, failed: 0, original: 0 });
    setLoaded(true);
    setOpen((current) => (current ? (data.items ?? []).find((item) => item.id === current.id) ?? current : null));
  }

  useEffect(() => {
    void load().catch(() => {
      setLoaded(true);
      setNote("Книжка фото сейчас не открывается.");
    });
  }, [tab, q]);

  async function act(action: string, id: string, extra: Record<string, unknown> = {}) {
    setBusy(id + action);
    setNote("");
    try {
      const response = await fetch("/api/admin/photos", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, id, ...extra }),
      });
      if (!response.ok) throw new Error("act");
      await load();
    } catch {
      setNote("Не удалось сохранить изменение.");
    } finally {
      setBusy("");
    }
  }

  function openCompare(item: Item) {
    setZoom(null);
    setOpen(item);
  }

  const empty = useMemo(() => !items.length, [items.length]);

  return (
    <>
      <div className="admin-head">
        <h1>Книжка фото</h1>
      </div>
      <p className="admin-muted admin-photos-lead">
        Очередь обработки: слева исходный кадр «До», справа обработанный кадр «После».
      </p>
      <div className="admin-tabs" role="tablist" aria-label="Статус чистки фото">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={tab === item.id ? "on" : undefined}
            onClick={() => {
              void navigate({ search: { tab: item.id } });
            }}
          >
            {item.label} · {counts[item.id]}
          </button>
        ))}
      </div>
      <div className="admin-filters admin-filters-search">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск по заголовку или источнику" />
      </div>
      {!loaded ? <p className="admin-note">Загружаем фото…</p> : null}
      {loaded && empty ? <p className="admin-note">Пока нет фото по этому фильтру.</p> : null}
      <div className="admin-photos">
        {items.map((item) => (
          <article className="admin-photo-card" key={item.id}>
            <div className="admin-photo-card-top">
              <div>
                <p className="admin-muted">
                  {item.sourceTitle}
                  {item.at ? ` · ${formatDate(item.at)}` : ""}
                </p>
                <h2>
                  <a href={`/admin/edit/${encodeURIComponent(item.id)}`}>{item.title}</a>
                </h2>
              </div>
              <span className={`admin-badge ${item.state === "failed" ? "expired" : item.state === "pending" ? "scheduled" : ""}`}>
                {STATE_LABEL[item.state] ?? item.state}
              </span>
            </div>
            <p className="admin-muted">Попыток: {item.attempts}</p>
            {item.cleanedAt || item.cleanNote ? (
              <p className="admin-photo-meta">
                {item.cleanedAt ? `Обработано ${formatMoscowCleanedAt(item.cleanedAt)}` : null}
                {item.cleanedAt && item.cleanNote ? " · " : null}
                {item.cleanNote}
              </p>
            ) : null}
            {item.error ? <p className="admin-error">{item.error}</p> : null}
            <div className="admin-photo-pair">
              <button type="button" className="admin-photo-shot" onClick={() => openCompare(item)} disabled={!item.originalThumb}>
                <span>До (оригинал)</span>
                {item.originalThumb ? <img src={item.originalThumb} alt="До (оригинал)" /> : <em>Нет кадра</em>}
              </button>
              <button type="button" className="admin-photo-shot" onClick={() => openCompare(item)} disabled={!item.cleanThumb && !item.originalThumb}>
                <span>После (обработано)</span>
                {item.cleanThumb ? <img src={item.cleanThumb} alt="После (обработано)" /> : <em>Ещё нет</em>}
              </button>
            </div>
            <div className="admin-photo-actions">
              <div className="admin-switch admin-photo-toggle">
                <button
                  type="button"
                  className={item.show === "clean" ? "on" : undefined}
                  disabled={busy === item.id + "show"}
                  onClick={() => void act("show", item.id, { show: "clean" })}
                >
                  Чистое
                </button>
                <button
                  type="button"
                  className={item.show === "original" ? "on" : undefined}
                  disabled={busy === item.id + "show"}
                  onClick={() => void act("show", item.id, { show: "original" })}
                >
                  Оригинал
                </button>
              </div>
              <button
                className="admin-btn-ghost"
                type="button"
                disabled={busy === item.id + "retry"}
                onClick={() => void act("retry", item.id)}
              >
                Повторить
              </button>
            </div>
          </article>
        ))}
      </div>
      {note ? <p className="admin-error">{note}</p> : null}
      {open ? (
        <div
          className="admin-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Сравнение фото"
          onClick={() => {
            setOpen(null);
            setZoom(null);
          }}
        >
          <div className={`admin-card admin-photo-compare${zoom ? " is-zoomed" : ""}`} onClick={(event) => event.stopPropagation()}>
            <div className="admin-head">
              <h2>{open.title}</h2>
              <button
                className="admin-btn-ghost"
                type="button"
                onClick={() => {
                  setOpen(null);
                  setZoom(null);
                }}
              >
                Закрыть
              </button>
            </div>
            {open.cleanedAt || open.cleanNote ? (
              <p className="admin-photo-meta">
                {open.cleanedAt ? `Обработано ${formatMoscowCleanedAt(open.cleanedAt)}` : null}
                {open.cleanedAt && open.cleanNote ? " · " : null}
                {open.cleanNote}
              </p>
            ) : null}
            <div className={`admin-photo-pair large${zoom ? " zoomed" : ""}`}>
              <figure className={zoom === "clean" ? "is-hidden" : undefined}>
                <figcaption>До</figcaption>
                {open.originalThumb ? (
                  <button type="button" className="admin-photo-zoom" onClick={() => setZoom(zoom === "original" ? null : "original")}>
                    <img
                      className={zoom === "original" ? "is-zoom" : undefined}
                      src={open.originalThumb}
                      alt="До, оригинал крупно"
                    />
                  </button>
                ) : (
                  <p className="admin-note">Оригинала нет</p>
                )}
              </figure>
              <figure className={zoom === "original" ? "is-hidden" : undefined}>
                <figcaption>После</figcaption>
                {open.cleanThumb ? (
                  <button type="button" className="admin-photo-zoom" onClick={() => setZoom(zoom === "clean" ? null : "clean")}>
                    <img
                      className={zoom === "clean" ? "is-zoom" : undefined}
                      src={open.cleanThumb}
                      alt="После, обработано крупно"
                    />
                  </button>
                ) : (
                  <p className="admin-note">Обработанного кадра ещё нет</p>
                )}
              </figure>
            </div>
            <p className="admin-muted admin-photo-zoom-hint">
              {zoom ? "Нажмите на кадр ещё раз, чтобы вернуть сравнение." : "Нажмите на кадр, чтобы открыть его крупно."}
            </p>
            <div className="admin-photo-actions">
              <div className="admin-switch admin-photo-toggle">
                <button
                  type="button"
                  className={open.show === "clean" ? "on" : undefined}
                  disabled={busy === open.id + "show"}
                  onClick={() => void act("show", open.id, { show: "clean" })}
                >
                  Показать чистое
                </button>
                <button
                  type="button"
                  className={open.show === "original" ? "on" : undefined}
                  disabled={busy === open.id + "show"}
                  onClick={() => void act("show", open.id, { show: "original" })}
                >
                  Показать оригинал
                </button>
              </div>
              <button
                className="admin-btn-ghost"
                type="button"
                disabled={busy === open.id + "retry"}
                onClick={() => void act("retry", open.id)}
              >
                Повторить
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
