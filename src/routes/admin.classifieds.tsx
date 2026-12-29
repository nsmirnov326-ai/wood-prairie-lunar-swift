import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { CLASSIFIED_CATEGORIES } from "@/lib/classifieds-view";

export const Route = createFileRoute("/admin/classifieds")({
  component: ClassifiedsPage,
});

type Status = "active" | "hidden" | "expired";
type Filter = "all" | Status;

type Item = {
  id: string;
  title: string;
  displayTitle: string;
  category: string;
  body: string;
  price: string;
  contactKind: "phone" | "email" | "social";
  contact: string;
  consent: boolean;
  hidden: boolean;
  createdAt: string;
  expiresAt: string;
  status: Status;
  remainingDays: number;
};

type Counts = { all: number; active: number; hidden: number; expired: number };

const TABS: { id: Filter; label: string }[] = [
  { id: "all", label: "Все" },
  { id: "active", label: "Активные" },
  { id: "hidden", label: "Скрытые" },
  { id: "expired", label: "Истёкшие" },
];

const STATUS_LABEL: Record<Status, string> = {
  active: "Активно",
  hidden: "Скрыто вручную",
  expired: "Истекло",
};

const CONTACT_LABEL: Record<Item["contactKind"], string> = {
  phone: "Телефон",
  email: "Почта",
  social: "Ссылка",
};

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
}

function expiryLabel(item: Item): string {
  if (item.status === "expired" || item.remainingDays <= 0) return "Истекло";
  const days = item.remainingDays;
  const mod10 = days % 10;
  const mod100 = days % 100;
  const word = mod10 === 1 && mod100 !== 11 ? "день" : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? "дня" : "дней";
  return `ещё ${days} ${word}`;
}

function preview(text: string): string {
  const clean = text.trim().replace(/\s+/g, " ");
  return clean.length > 180 ? `${clean.slice(0, 180)}…` : clean;
}

function ClassifiedsPage() {
  const [items, setItems] = useState<Item[]>([]);
  const [counts, setCounts] = useState<Counts>({ all: 0, active: 0, hidden: 0, expired: 0 });
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const [editing, setEditing] = useState<Item | null>(null);
  const [loaded, setLoaded] = useState(false);

  async function load(nextFilter = filter, nextQ = q) {
    const params = new URLSearchParams();
    if (nextFilter !== "all") params.set("status", nextFilter);
    if (nextQ.trim()) params.set("q", nextQ.trim());
    const response = await fetch(`/api/admin/classifieds?${params}`);
    if (!response.ok) throw new Error("load");
    const data = (await response.json()) as { items?: Item[]; counts?: Counts };
    setItems(data.items ?? []);
    setCounts(data.counts ?? { all: 0, active: 0, hidden: 0, expired: 0 });
    setLoaded(true);
  }

  useEffect(() => {
    void load().catch(() => {
      setLoaded(true);
      setNote("Список объявлений сейчас не открывается.");
    });
  }, [filter, q]);

  async function act(action: string, id: string, extra: Record<string, unknown> = {}) {
    setBusy(id + action);
    setNote("");
    try {
      const response = await fetch("/api/admin/classifieds", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, id, ...extra }),
      });
      if (!response.ok) throw new Error("act");
      await load();
      if (editing?.id === id && action !== "edit") setEditing(null);
    } catch {
      setNote("Не удалось сохранить изменение.");
    } finally {
      setBusy("");
    }
  }

  const empty = useMemo(() => !items.length, [items.length]);

  return (
    <>
      <div className="admin-head">
        <h1>Объявления</h1>
      </div>
      <div className="admin-tabs" role="tablist" aria-label="Статус объявлений">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={filter === tab.id}
            className={filter === tab.id ? "on" : undefined}
            onClick={() => setFilter(tab.id)}
          >
            {tab.label} · {counts[tab.id]}
          </button>
        ))}
      </div>
      <div className="admin-filters admin-filters-search">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск по тексту, категории или контакту" />
      </div>
      {!loaded ? <p className="admin-note">Загружаем объявления…</p> : null}
      {loaded && empty ? <p className="admin-note">Пока нет объявлений по этому фильтру.</p> : null}
      <div className="admin-classifieds">
        {items.map((item) => (
          <article className="admin-classified" key={item.id}>
            <div className="admin-classified-top">
              <div>
                <p className="admin-muted">{item.category}</p>
                <h2>{item.displayTitle}</h2>
              </div>
              <span className={`admin-badge ${item.status}`}>{STATUS_LABEL[item.status]}</span>
            </div>
            <p className="admin-classified-body">{preview(item.body)}</p>
            {item.price ? <p className="admin-classified-price">{item.price}</p> : null}
            <dl className="admin-classified-meta">
              <div>
                <dt>{CONTACT_LABEL[item.contactKind]}</dt>
                <dd>{item.contact}</dd>
              </div>
              <div>
                <dt>Согласие на ПДн</dt>
                <dd>{item.consent ? "подтверждено" : "не подтверждено"}</dd>
              </div>
              <div>
                <dt>Опубликовано</dt>
                <dd>{formatDate(item.createdAt)}</dd>
              </div>
              <div>
                <dt>До снятия</dt>
                <dd>{expiryLabel(item)}</dd>
              </div>
            </dl>
            <div className="admin-classified-actions">
              <button className="admin-btn-ghost" type="button" onClick={() => setEditing(item)}>
                Изменить
              </button>
              {item.hidden ? (
                <button
                  className="admin-btn-ghost"
                  type="button"
                  disabled={busy === item.id + "restore"}
                  onClick={() => void act("restore", item.id)}
                >
                  Вернуть на сайт
                </button>
              ) : (
                <button
                  className="admin-btn-ghost"
                  type="button"
                  disabled={busy === item.id + "hide"}
                  onClick={() => void act("hide", item.id)}
                >
                  Скрыть временно
                </button>
              )}
              <button
                className="admin-btn-ghost"
                type="button"
                disabled={busy === item.id + "extend"}
                onClick={() => void act("extend", item.id)}
              >
                Продлить на 30 дней
              </button>
              <button
                className="admin-btn-danger"
                type="button"
                disabled={busy === item.id + "delete"}
                onClick={() => {
                  if (confirm("Удалить объявление без возможности восстановления?")) void act("delete", item.id);
                }}
              >
                Удалить
              </button>
            </div>
          </article>
        ))}
      </div>
      {note ? <p className="admin-error">{note}</p> : null}
      {editing ? (
        <EditDialog
          item={editing}
          busy={busy.startsWith(editing.id)}
          onClose={() => setEditing(null)}
          onSave={async (fields) => {
            await act("edit", editing.id, fields);
            setEditing(null);
          }}
        />
      ) : null}
    </>
  );
}

function EditDialog({
  item,
  busy,
  onClose,
  onSave,
}: {
  item: Item;
  busy: boolean;
  onClose: () => void;
  onSave: (fields: {
    title: string;
    category: string;
    body: string;
    price: string;
    contactKind: Item["contactKind"];
    contact: string;
  }) => Promise<void>;
}) {
  const [title, setTitle] = useState(item.title);
  const [category, setCategory] = useState(item.category);
  const [body, setBody] = useState(item.body);
  const [price, setPrice] = useState(item.price);
  const [contactKind, setContactKind] = useState(item.contactKind);
  const [contact, setContact] = useState(item.contact);
  const categories = CLASSIFIED_CATEGORIES.includes(category as (typeof CLASSIFIED_CATEGORIES)[number])
    ? CLASSIFIED_CATEGORIES
    : [category, ...CLASSIFIED_CATEGORIES];

  return (
    <div className="admin-modal" role="dialog" aria-modal="true" aria-labelledby="classified-edit-title">
      <form
        className="admin-card admin-classified-form"
        onSubmit={(event) => {
          event.preventDefault();
          void onSave({ title, category, body, price, contactKind, contact });
        }}
      >
        <h2 id="classified-edit-title">Изменить объявление</h2>
        <label className="admin-field">
          <span>Заголовок</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="admin-field">
          <span>Раздел</span>
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            {categories.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
        </label>
        <label className="admin-field">
          <span>Текст</span>
          <textarea value={body} onChange={(e) => setBody(e.target.value)} />
        </label>
        <label className="admin-field">
          <span>Цена</span>
          <input value={price} onChange={(e) => setPrice(e.target.value)} />
        </label>
        <label className="admin-field">
          <span>Как связаться</span>
          <select value={contactKind} onChange={(e) => setContactKind(e.target.value as Item["contactKind"])}>
            <option value="phone">Телефон</option>
            <option value="email">Почта</option>
            <option value="social">Ссылка</option>
          </select>
        </label>
        <label className="admin-field">
          <span>Контакт</span>
          <input value={contact} onChange={(e) => setContact(e.target.value)} />
        </label>
        <div className="admin-classified-actions">
          <button className="admin-btn" type="submit" disabled={busy}>
            Сохранить
          </button>
          <button className="admin-btn-ghost" type="button" onClick={onClose}>
            Отмена
          </button>
        </div>
      </form>
    </div>
  );
}
