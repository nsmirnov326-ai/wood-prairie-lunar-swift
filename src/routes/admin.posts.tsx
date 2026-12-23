import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";

export const Route = createFileRoute("/admin/posts")({
  component: PostsPage,
});

type Item = {
  id: string;
  title: string;
  category: string;
  sourceTitle: string;
  at: string | null;
  manual: boolean;
  image: string | null;
};

const LABEL: Record<string, string> = {
  news: "Новости",
  zhkh: "ЖКХ",
  transport: "Транспорт",
  afisha: "Афиша",
};

function PostsPage() {
  const [items, setItems] = useState<Item[]>([]);
  const [sources, setSources] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [source, setSource] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    void fetch("/api/admin/posts")
      .then((response) => response.json())
      .then((data: { items?: Item[] }) => {
        const names = [...new Set((data.items ?? []).map((item) => item.sourceTitle).filter(Boolean))].sort();
        setSources(names);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (category) params.set("category", category);
    if (source) params.set("source", source);
    void fetch(`/api/admin/posts?${params}`)
      .then((response) => response.json())
      .then((data: { items?: Item[] }) => setItems(data.items ?? []))
      .catch(() => setNote("Список сейчас не открывается."));
  }, [q, category, source]);

  return (
    <>
      <div className="admin-head">
        <h1>Публикации</h1>
        <a className="admin-btn" href="/admin/new" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }}>
          Новая новость
        </a>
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
      <table className="admin-table">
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
            <tr key={item.id} onClick={() => (location.href = `/admin/edit/${encodeURIComponent(item.id)}`)}>
              <td>{item.image ? <img className="admin-thumb" src={item.image} alt="" /> : <span className="admin-thumb" />}</td>
              <td>{item.title}</td>
              <td>{LABEL[item.category] ?? item.category}</td>
              <td>{item.manual ? "Ручная" : item.sourceTitle}</td>
              <td className="admin-muted">{item.at ? item.at.slice(0, 10) : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      {!items.length ? <p className="admin-note">Пока нет публикаций по этому фильтру.</p> : null}
      {note ? <p className="admin-error">{note}</p> : null}
    </>
  );
}
