import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { IssueFrame } from "@/components/paper";
import { loadAdminFlag } from "@/lib/admin/flag";
import { loadCityPages } from "@/lib/city-pages";
import css from "../vypusk.css?raw";

export const Route = createFileRoute("/admin")({
  loader: async () => {
    const [pages, admin] = await Promise.all([loadCityPages(), loadAdminFlag()]);
    return { pages, admin, enabled: true };
  },
  component: AdminPage,
});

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
            <>
              <p>
                <button className="btn" type="button" onClick={() => void logout()}>
                  Выйти
                </button>{" "}
                <a className="btn" href="/admin/settings">
                  Настройки
                </a>
              </p>
              <h2>Написать публикацию</h2>
              <div className="fm">
                <label htmlFor="h">Заголовок</label>
                <input id="h" value={headline} onChange={(e) => setHeadline(e.target.value)} />
                <label htmlFor="l">Лид</label>
                <textarea id="l" value={lead} onChange={(e) => setLead(e.target.value)} />
                <label htmlFor="b">Текст</label>
                <textarea id="b" value={body} onChange={(e) => setBody(e.target.value)} />
                <label htmlFor="cat">Рубрика</label>
                <select id="cat" value={category} onChange={(e) => setCategory(e.target.value)}>
                  <option value="news">Новости</option>
                  <option value="zhkh">ЖКХ</option>
                  <option value="transport">Транспорт</option>
                  <option value="afisha">Афиша</option>
                </select>
                <label htmlFor="img">Ссылка на картинку</label>
                <input id="img" value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} />
                <button className="btn" type="button" onClick={() => void publish()}>
                  Опубликовать
                </button>
              </div>
            </>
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
