import { pageHead, SEO_PAGES } from "@/lib/seo";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Kicker } from "@/components/site-shell";

export const Route = createFileRoute("/ads")({
  head: () => pageHead(SEO_PAGES.ads), component: AdsPage });

type Ad = {
  id: string;
  kind: string;
  title: string;
  contact: string;
};

const KINDS = ["Работа", "Услуги", "Недвижимость", "Потеряшки"];
const KEY = "kras-ads";

function AdsPage() {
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
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div>
        <Kicker>Объявления</Kicker>
        <h1 className="mt-2 font-serif text-4xl text-navy">Доска города</h1>
        <p className="mt-3 max-w-2xl text-muted">
          Объявление сохраняется только в этом браузере. Это черновик доски, не общая база.
        </p>
        {ads.length === 0 ? (
          <p className="mt-8 border border-dashed border-line p-6 text-muted">Пока пусто. Добавьте первое справа.</p>
        ) : (
          <ul className="mt-8 divide-y divide-line">
            {ads.map((ad) => (
              <li key={ad.id} className="py-4">
                <p className="text-xs font-semibold tracking-widest text-brick uppercase">{ad.kind}</p>
                <h2 className="mt-1 font-serif text-2xl">{ad.title}</h2>
                <p className="mt-1 text-muted">{ad.contact}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
      <form onSubmit={publish} className="h-fit border border-line p-5">
        <h2 className="font-serif text-2xl text-navy">Подать</h2>
        <label className="mt-4 block text-sm font-semibold">
          Раздел
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value)}
            className="mt-1 w-full border border-line bg-paper px-3 py-3 text-base"
          >
            {KINDS.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <label className="mt-3 block text-sm font-semibold">
          Текст
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="mt-1 w-full border border-line bg-paper px-3 py-3 text-base"
            maxLength={140}
          />
        </label>
        <label className="mt-3 block text-sm font-semibold">
          Контакт
          <input
            required
            value={contact}
            onChange={(e) => setContact(e.target.value)}
            className="mt-1 w-full border border-line bg-paper px-3 py-3 text-base"
            maxLength={80}
          />
        </label>
        <button type="submit" className="mt-4 w-full bg-navy px-4 py-3 font-semibold text-paper">
          Опубликовать у себя
        </button>
      </form>
    </div>
  );
}
