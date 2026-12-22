import { createFileRoute, Outlet, useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { IssueFrame } from "@/components/paper";
import { loadAdminFlag } from "@/lib/admin/flag";
import { loadCityPages } from "@/lib/city-pages";
import css from "../vypusk.css?raw";

export const Route = createFileRoute("/admin")({
  loader: async () => {
    const [pages, admin] = await Promise.all([loadCityPages(), loadAdminFlag()]);
    return { pages, admin, enabled: true };
  },
  component: AdminRoute,
});

function AdminRoute() {
  const { admin } = Route.useLoaderData();
  const path = useRouterState({ select: (state) => state.location.pathname }).replace(/\/$/, "");
  if (path !== "/admin" && admin) return <Outlet />;
  return <AdminPage />;
}

type DeskItem = {
  id: string;
  title: string;
  section: string;
  sectionLabel?: string;
  at: string | null;
  status: string;
  source: string;
  imageShow?: string;
  imageState?: string;
  eventDate?: string | null;
};

function RouteEditor({
  act,
}: {
  act: (action: string, id: string, extra?: Record<string, unknown>) => Promise<void>;
}) {
  const [number, setNumber] = useState("");
  const [name, setName] = useState("");
  const [stops, setStops] = useState("");
  const [times, setTimes] = useState("");
  const [weekend, setWeekend] = useState("");
  function parseStops(text: string) {
    return text
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [stopName, lat, lon] = line.split("|").map((part) => part.trim());
        const stop: { name: string; lat?: number; lon?: number } = { name: stopName ?? "" };
        if (lat && lon && Number.isFinite(Number(lat)) && Number.isFinite(Number(lon))) {
          stop.lat = Number(lat);
          stop.lon = Number(lon);
        }
        return stop;
      });
  }
  function timesOf(text: string) {
    return text
      .split(/[\n,]/)
      .map((part) => part.trim())
      .filter((part) => /^\d{1,2}:\d{2}$/.test(part));
  }
  return (
    <div className="fm">
      <p>
        Номер, название и остановки. Координаты необязательны: «Название | 56.12 | 38.14». Время отправления — ЧЧ:ММ.
        Если время не указано, на сайте будет «Расписание ещё не заполнено».
      </p>
      <input value={number} onChange={(e) => setNumber(e.target.value)} placeholder="Номер" />
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Название" />
      <textarea value={stops} onChange={(e) => setStops(e.target.value)} placeholder="Остановки туда, по одной на строку" />
      <textarea value={times} onChange={(e) => setTimes(e.target.value)} placeholder="Будни, ЧЧ:ММ" />
      <textarea value={weekend} onChange={(e) => setWeekend(e.target.value)} placeholder="Выходные, ЧЧ:ММ" />
      <button
        className="btn"
        type="button"
        onClick={() =>
          void act("route-save", number.trim(), {
            route: {
              id: number.trim(),
              number: number.trim(),
              name: name.trim(),
              forward: parseStops(stops),
              back: [],
              weekday: timesOf(times),
              weekend: timesOf(weekend),
            },
          })
        }
      >
        Сохранить маршрут
      </button>
    </div>
  );
}

function Desk(props: {
  onLogout: () => void;
  headline: string;
  lead: string;
  body: string;
  category: string;
  imageUrl: string;
  setHeadline: (value: string) => void;
  setLead: (value: string) => void;
  setBody: (value: string) => void;
  setCategory: (value: string) => void;
  setImageUrl: (value: string) => void;
  onPublish: () => void;
}) {
  const [tab, setTab] = useState("news");
  const [items, setItems] = useState<DeskItem[]>([]);
  const [query, setQuery] = useState("");
  const [section, setSection] = useState("all");
  const [status, setStatus] = useState("all");
  const [note, setNote] = useState("");
  async function reload() {
    const data = (await fetch("/api/admin/desk").then((response) => response.json())) as { items?: DeskItem[] };
    setItems(data.items ?? []);
  }
  useEffect(() => {
    void reload();
  }, []);
  async function act(action: string, id: string, extra: Record<string, unknown> = {}) {
    const response = await fetch("/api/admin/desk", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, id, ...extra }),
    });
    setNote(response.ok ? "Готово." : "Не вышло. Нужна база.");
    if (response.ok) void reload();
  }
  const shown = items.filter((item) => {
    if (section !== "all" && item.section !== section) return false;
    if (status !== "all" && item.status !== status) return false;
    if (query && !`${item.title} ${item.id}`.toLowerCase().includes(query.toLowerCase())) return false;
    return true;
  });
  return (
    <>
      <p>
        <button className="btn" type="button" onClick={props.onLogout}>
          Выйти
        </button>
      </p>
      <div className="tabs">
        {[
          ["news", "Новости"],
          ["afisha", "Афиша"],
          ["undated", "Ждут даты"],
          ["notes", "Объявления"],
          ["routes", "Маршруты"],
          ["ads", "Реклама"],
          ["settings", "Настройки"],
        ].map(([id, title]) => (
          <button key={id} type="button" className={tab === id ? "on" : ""} onClick={() => setTab(id)}>
            {title}
          </button>
        ))}
      </div>
      {tab === "news" || tab === "afisha" || tab === "undated" ? (
        <>
          <div className="fm">
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Поиск" />
            <select value={section} onChange={(e) => setSection(e.target.value)}>
              <option value="all">Все разделы</option>
              <option value="news">Новости</option>
              <option value="water">ЖКХ</option>
              <option value="transport">Транспорт</option>
              <option value="afisha">Афиша</option>
            </select>
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="all">Любой статус</option>
              <option value="видно">Видно</option>
              <option value="скрыто">Скрыто</option>
              <option value="ждёт пересказ">Ждёт пересказ</option>
              <option value="пересказ не вышел">Пересказ не вышел</option>
              <option value="чистится фото">Чистится фото</option>
            </select>
          </div>
          {shown
            .filter((item) => (tab === "afisha" ? item.section === "afisha" : true))
            .filter((item) => (tab === "undated" ? item.section === "afisha" && !item.eventDate : true))
            .map((item) => (
              <article key={item.id} className="ad">
                <b>{item.title}</b> <span className="chip">{item.status}</span>
                <span className="mt">
                  {" "}
                  {item.sectionLabel ?? item.section} · {item.source}
                  {item.at ? ` · ${item.at}` : ""}
                  {item.eventDate ? ` · ${item.eventDate}` : ""}
                </span>
                {item.section === "afisha" && !item.eventDate ? <span className="chip">без даты</span> : null}
                {item.section === "afisha" ? (
                  <input
                    type="date"
                    aria-label="Дата события"
                    defaultValue={item.eventDate ?? ""}
                    onChange={(event) => {
                      if (event.target.value) void act("event-date", item.id, { date: event.target.value });
                    }}
                  />
                ) : null}
                <p>
                  <a href={`/archive/${encodeURIComponent(item.id)}#edit`}>Изменить</a>{" "}
                  <button className="x" type="button" onClick={() => void act("hide", item.id)}>
                    Скрыть
                  </button>
                  <button className="x" type="button" onClick={() => void act("show", item.id)}>
                    Показать
                  </button>
                  <button className="x" type="button" onClick={() => void act("rewrite", item.id)}>
                    Переписать снова
                  </button>
                  <button
                    className="x"
                    type="button"
                    onClick={() => void act("photo-show", item.id, { show: item.imageShow === "original" ? "clean" : "original" })}
                  >
                    {item.imageShow === "original" ? "Показать очищенное" : "Показать оригинал"}
                  </button>
                  <button className="x" type="button" onClick={() => void act("photo-clean", item.id)}>
                    Очистить снова
                  </button>
                  <button
                    className="x"
                    type="button"
                    onClick={() => {
                      if (confirm("Удалить эту публикацию?")) void act("delete", item.id);
                    }}
                  >
                    Удалить
                  </button>
                </p>
                <button
                  className="x"
                  type="button"
                  onClick={() => {
                    const image = prompt("Ссылка на фото или вставьте data-url");
                    if (image) void act("photo", item.id, { image });
                  }}
                >
                  Фото
                </button>
                <label className="x">
                  Файл
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (!file || file.size > 900_000) {
                        setNote("Файл до 900 КБ, jpg, png или webp.");
                        return;
                      }
                      const reader = new FileReader();
                      reader.onload = () => void act("photo", item.id, { image: String(reader.result) });
                      reader.readAsDataURL(file);
                    }}
                  />
                </label>
              </article>
            ))}
          <h2>Написать публикацию</h2>
          <div className="fm">
            <input value={props.headline} onChange={(e) => props.setHeadline(e.target.value)} placeholder="Заголовок" />
            <textarea value={props.lead} onChange={(e) => props.setLead(e.target.value)} placeholder="Лид" />
            <textarea value={props.body} onChange={(e) => props.setBody(e.target.value)} placeholder="Текст" />
            <select value={props.category} onChange={(e) => props.setCategory(e.target.value)}>
              <option value="news">Новости</option>
              <option value="zhkh">ЖКХ</option>
              <option value="transport">Транспорт</option>
              <option value="afisha">Афиша</option>
            </select>
            <input value={props.imageUrl} onChange={(e) => props.setImageUrl(e.target.value)} placeholder="Ссылка на картинку" />
            <button className="btn" type="button" onClick={props.onPublish}>
              Опубликовать
            </button>
          </div>
        </>
      ) : null}
      {tab === "routes" ? <RouteEditor act={act} /> : null}
      {tab === "notes" ? <p className="mt">Снять объявление можно здесь, если знаете его id. Список живёт 30 дней.</p> : null}
      {tab === "notes" ? (
        <button className="btn" type="button" onClick={() => {
          const id = prompt("id объявления");
          if (id) void act("delete-note", id);
        }}>
          Удалить объявление
        </button>
      ) : null}
      {tab === "ads" ? (
        <div className="fm">
          <p>Форматы: полоска под шапкой 728×90, карточка в ленте 600×400, боковой блок 300×250. jpg, png или webp, до 900 КБ.</p>
          <select id="slot" defaultValue="header">
            <option value="header">Под шапкой, 728×90</option>
            <option value="feed">В ленте, 600×400</option>
            <option value="side">Сбоку, 300×250</option>
          </select>
          <input id="adlink" placeholder="Ссылка" />
          <input id="adimg" placeholder="Адрес картинки" />
          <input id="adfrom" type="date" />
          <input id="adto" type="date" />
          <button
            className="btn"
            type="button"
            onClick={() => {
              const slot = (document.getElementById("slot") as HTMLSelectElement).value;
              const link = (document.getElementById("adlink") as HTMLInputElement).value;
              const image = (document.getElementById("adimg") as HTMLInputElement).value;
              const startsOn = (document.getElementById("adfrom") as HTMLInputElement).value;
              const endsOn = (document.getElementById("adto") as HTMLInputElement).value;
              void act("ad", "", { slot, link, image, startsOn, endsOn, active: true });
            }}
          >
            Поставить рекламу
          </button>
        </div>
      ) : null}
      {tab === "settings" ? (
        <p>
          <a className="btn" href="/admin/settings">
            Сценарий и ключ
          </a>
        </p>
      ) : null}
      {note ? <p className="lead" role="status">{note}</p> : null}
    </>
  );
}

function AdminPage() {
  const { pages, admin } = Route.useLoaderData();
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [headline, setHeadline] = useState("");
  const [lead, setLead] = useState("");
  const [body, setBody] = useState("");
  const [category, setCategory] = useState("news");
  const [imageUrl, setImageUrl] = useState("");
  async function login() {
    const response = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password }),
    });
    if (response.ok) location.reload();
    else setMessage(response.status === 429 ? "Слишком часто. Подождите минуту." : "Неверный пароль.");
  }
  async function logout() {
    await fetch("/api/admin/logout", { method: "POST" });
    location.href = "/";
  }
  async function publish() {
    const response = await fetch("/api/admin/post", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ headline, lead, body, category, imageUrl }),
    });
    const data = (await response.json()) as { id?: string };
    if (response.ok && data.id) location.href = `/archive/${encodeURIComponent(data.id)}`;
    else setMessage("Не сохранилось. Нужна база архива.");
  }
  return (
    <>
      <style>{css}</style>
      <IssueFrame pages={pages} homeHash={false}>
        <article className="pg">
          <h1>Служебный вход</h1>
          {admin ? (
            <Desk
              onLogout={() => void logout()}
              headline={headline}
              lead={lead}
              body={body}
              category={category}
              imageUrl={imageUrl}
              setHeadline={setHeadline}
              setLead={setLead}
              setBody={setBody}
              setCategory={setCategory}
              setImageUrl={setImageUrl}
              onPublish={() => void publish()}
            />
          ) : (
            <div className="fm">
              <label htmlFor="pw">Пароль</label>
              <input id="pw" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
              <button className="btn" type="button" onClick={() => void login()}>
                Войти
              </button>
            </div>
          )}
          {message ? <p className="mt">{message}</p> : null}
        </article>
      </IssueFrame>
    </>
  );
}
