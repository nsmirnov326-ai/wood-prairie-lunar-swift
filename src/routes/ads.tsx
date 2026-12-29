import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { IssueFrame } from "@/components/paper";
import { loadCityPages } from "@/lib/city-pages";
import css from "../vypusk.css?raw";

export const Route = createFileRoute("/ads")({
  loader: () => loadCityPages(),
  component: AdsPage,
});

type Ad = {
  id: string;
  kind: string;
  title: string;
  contact: string;
};

const KINDS = ["Работа", "Услуги", "Недвижимость", "Потеряшки"];
const KEY = "kras-ads";

function AdsPage() {
  const pages = Route.useLoaderData();
  const [ads, setAds] = useState<Ad[]>([]);
  const [kind, setKind] = useState(KINDS[0]);
  const [title, setTitle] = useState("");
  const [contact, setContact] = useState("");

  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) setAds(JSON.parse(raw) as Ad[]);
    } catch {
      setAds([]);
    }
  }, []);

  function publish(e: React.FormEvent) {
    e.preventDefault();
    const next = [{ id: crypto.randomUUID(), kind, title: title.trim(), contact: contact.trim() }, ...ads].slice(0, 30);
    setAds(next);
    localStorage.setItem(KEY, JSON.stringify(next));
    setTitle("");
    setContact("");
  }

  return (
    <>
      <style>{css}</style>
      <IssueFrame pages={pages} current="ads" homeHash={false}>
        <div className="pg">
          <h1>Объявления</h1>
          <p className="lead">Объявление сохраняется только в этом браузере. Это черновик доски, не общая база.</p>
          <form className="fm" onSubmit={publish}>
            <label htmlFor="ad-kind">Раздел</label>
            <select id="ad-kind" value={kind} onChange={(e) => setKind(e.target.value)}>
              {KINDS.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
            <label htmlFor="ad-title">Текст</label>
            <input
              id="ad-title"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={140}
            />
            <label htmlFor="ad-contact">Контакт</label>
            <input
              id="ad-contact"
              required
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              maxLength={80}
            />
            <button className="btn" type="submit">
              Опубликовать у себя
            </button>
          </form>
          {ads.length === 0 ? (
            <p className="none">Пока пусто. Добавьте первое выше.</p>
          ) : (
            ads.map((ad) => (
              <div className="ad" key={ad.id}>
                <span className="chip">{ad.kind}</span>
                <h2>{ad.title}</h2>
                <p className="mt">{ad.contact}</p>
              </div>
            ))
          )}
        </div>
      </IssueFrame>
    </>
  );
}
