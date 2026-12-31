import { createFileRoute, Outlet, useRouterState } from "@tanstack/react-router";
import { useState } from "react";
import { loadAdminFlag } from "@/lib/admin/flag";
import css from "../admin.css?raw";

export const Route = createFileRoute("/admin")({
  loader: async () => ({ admin: await loadAdminFlag() }),
  component: AdminLayout,
});

function AdminLayout() {
  const { admin } = Route.useLoaderData();
  const path = useRouterState({ select: (state) => state.location.pathname }).replace(/\/$/, "") || "/admin";
  if (!admin) return <Login />;
  const editor = path === "/admin/new" || path.startsWith("/admin/edit/");
  return (
    <div className="admin-root">
      <style>{css}</style>
      {editor ? (
        <Outlet />
      ) : (
        <div className="admin-shell">
          <nav className="admin-nav">
            <a
              className="admin-brand"
              href="https://kumazor.ru/"
              target="_blank"
              rel="noreferrer"
              aria-label="Kumazor Editorial"
            >
              <img src="https://kumazor.ru/kuma-logo.png?v=3" alt="Kumazor" width={40} height={40} />
              <span className="admin-brand-text">
                <span className="admin-brand-word">Kumazor</span>
                <span className="admin-brand-sub">Editorial</span>
              </span>
            </a>
            <a href="/admin" className={path === "/admin" ? "on" : undefined}>
              Сводка
            </a>
            <a href="/admin/monitoring" className={path === "/admin/monitoring" ? "on" : undefined}>
              Мониторинг
            </a>
            <a href="/admin/status" className={path === "/admin/status" ? "on" : undefined}>
              Сейчас в городе
            </a>
            <a href="/admin/posts" className={path === "/admin/posts" ? "on" : undefined}>
              Публикации
            </a>
            <a href="/admin/new" className={path === "/admin/new" ? "on" : undefined}>
              Новая новость
            </a>
            <a href="/admin/classifieds" className={path === "/admin/classifieds" ? "on" : undefined}>
              Объявления
            </a>
            <a href="/admin/ads" className={path === "/admin/ads" ? "on" : undefined}>
              Реклама
            </a>
            <a href="/admin/photos" className={path === "/admin/photos" ? "on" : undefined}>
              Книжка фото
            </a>
            <div className="spacer" />
            <a className="admin-site" href="/" target="_blank" rel="noreferrer">
              Открыть сайт СМИ ↗
            </a>
            <button
              className="admin-btn-ghost"
              type="button"
              onClick={() => {
                void fetch("/api/admin/logout", { method: "POST" }).then(() => {
                  location.href = "/";
                });
              }}
            >
              Выйти
            </button>
          </nav>
          <div className="admin-main">
            <Outlet />
          </div>
        </div>
      )}
    </div>
  );
}

function Login() {
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  async function login() {
    const response = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password }),
    });
    if (response.ok) location.reload();
    else setMessage(response.status === 429 ? "Слишком часто. Подождите минуту." : "Неверный пароль.");
  }
  return (
    <div className="admin-root admin-login">
      <style>{css}</style>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void login();
        }}
      >
        <h1>Служебный вход</h1>
        <label className="admin-field">
          <span>Пароль</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <button className="admin-btn" type="submit">
          Войти
        </button>
        {message ? <p className="admin-error">{message}</p> : null}
      </form>
    </div>
  );
}
