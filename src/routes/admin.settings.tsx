import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { IssueFrame } from "@/components/paper";
import { loadAdminSettings } from "@/lib/admin/settings-page";
import { loadCityPages } from "@/lib/city-pages";
import css from "../vypusk.css?raw";

export const Route = createFileRoute("/admin/settings")({
  loader: async () => {
    const [pages, settings] = await Promise.all([loadCityPages(), loadAdminSettings()]);
    return { pages, settings };
  },
  component: SettingsPage,
});

function SettingsPage() {
  const { pages, settings } = Route.useLoaderData();
  const [prompt, setPrompt] = useState(settings?.prompt ?? "");
  const [apiKey, setApiKey] = useState("");
  const [message, setMessage] = useState("");
  const [keyState, setKeyState] = useState(settings?.keyState ?? "не задан");
  const [keyMask, setKeyMask] = useState(settings?.keyMask ?? null);
  const [cfAccount, setCfAccount] = useState(settings?.cfAccount ?? "ae30efe1cbde5fa4009b0c602e0c14e9");
  const [cfToken, setCfToken] = useState("");
  const [cfEnabled, setCfEnabled] = useState(settings?.cfEnabled ?? false);
  const [cfCap, setCfCap] = useState(settings?.cfCap ?? 30);
  const [cfToday, setCfToday] = useState(settings?.cfToday ?? 0);
  const [cfKeyState, setCfKeyState] = useState(settings?.cfKeyState ?? "не задан");
  const [cfKeyMask, setCfKeyMask] = useState(settings?.cfKeyMask ?? null);
  const [cfTokenSource, setCfTokenSource] = useState(settings?.cfTokenSource ?? "не задан");
  const [cfErrors, setCfErrors] = useState(settings?.cfErrors ?? 0);
  const [cfPending, setCfPending] = useState(settings?.cfPending ?? 0);
  const [cfFailed, setCfFailed] = useState(settings?.cfFailed ?? 0);
  const [cfLastError, setCfLastError] = useState(settings?.cfLastError ?? null);
  const [cfLastErrorAt, setCfLastErrorAt] = useState(settings?.cfLastErrorAt ?? null);
  const [cfLastOkAt, setCfLastOkAt] = useState(settings?.cfLastOkAt ?? null);
  async function save(resetPrompt = false) {
    const response = await fetch("/api/admin/settings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        prompt: resetPrompt ? undefined : prompt,
        apiKey,
        resetPrompt,
        cfAccount,
        cfToken,
        cfEnabled,
        cfCap,
      }),
    });
    if (response.status === 401) {
      setMessage("Нет прав. Войдите снова.");
      return;
    }
    if (!response.ok) {
      setMessage("Не сохранилось.");
      return;
    }
    const data = (await response.json()) as {
      prompt: string;
      keyState: "задан" | "не задан";
      keyMask: string | null;
      cfAccount?: string;
      cfEnabled?: boolean;
      cfCap?: number;
      cfToday?: number;
      cfKeyState?: "задан" | "не задан";
      cfKeyMask?: string | null;
      cfTokenSource?: string;
      cfErrors?: number;
      cfPending?: number;
      cfFailed?: number;
      cfLastError?: string | null;
      cfLastErrorAt?: string | null;
      cfLastOkAt?: string | null;
    };
    setPrompt(data.prompt);
    setKeyState(data.keyState);
    setKeyMask(data.keyMask);
    setApiKey("");
    if (data.cfAccount) setCfAccount(data.cfAccount);
    if (typeof data.cfEnabled === "boolean") setCfEnabled(data.cfEnabled);
    if (typeof data.cfCap === "number") setCfCap(data.cfCap);
    if (typeof data.cfToday === "number") setCfToday(data.cfToday);
    if (data.cfKeyState) setCfKeyState(data.cfKeyState);
    setCfKeyMask(data.cfKeyMask ?? null);
    if (data.cfTokenSource) setCfTokenSource(data.cfTokenSource);
    if (typeof data.cfErrors === "number") setCfErrors(data.cfErrors);
    if (typeof data.cfPending === "number") setCfPending(data.cfPending);
    if (typeof data.cfFailed === "number") setCfFailed(data.cfFailed);
    setCfLastError(data.cfLastError ?? null);
    setCfLastErrorAt(data.cfLastErrorAt ?? null);
    setCfLastOkAt(data.cfLastOkAt ?? null);
    setCfToken("");
    setMessage(resetPrompt ? "Промпт сброшен." : "Сохранено.");
  }
  if (!settings) {
    return (
      <>
        <style>{css}</style>
        <IssueFrame pages={pages} homeHash={false}>
          <article className="pg">
            <h1>Нет доступа</h1>
            <p>Сценарий и ключ открываются только после служебного входа.</p>
            <p>
              <a href="/admin">Служебный вход</a>
            </p>
          </article>
        </IssueFrame>
      </>
    );
  }
  return (
    <>
      <style>{css}</style>
      <IssueFrame pages={pages} homeHash={false} admin>
        <article className="pg">
          <h1>Настройки редакции</h1>
          <p className="mt">
            Ключ DeepSeek: {keyState}
            {keyMask ? ` ${keyMask}` : ""}
          </p>
          <div className="fm">
            <label htmlFor="prompt">Сценарий редакции</label>
            <textarea id="prompt" rows={16} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
            <label htmlFor="key">Новый ключ DeepSeek</label>
            <input id="key" type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} autoComplete="off" />
            <div className="acts">
              <button className="btn" type="button" onClick={() => void save(false)}>
                Сохранить сценарий и ключ
              </button>
              <button className="btn ghost" type="button" onClick={() => void save(true)}>
                Сбросить сценарий
              </button>
            </div>
            <h2>Очистка фото</h2>
            <label htmlFor="cf-account">Cloudflare Account ID</label>
            <input id="cf-account" value={cfAccount} onChange={(e) => setCfAccount(e.target.value)} />
            <p className="mt">
              Токен Cloudflare: {cfKeyState}
              {cfKeyMask ? ` ${cfKeyMask}` : ""}
            </p>
            <label htmlFor="cf-token">Новый токен Cloudflare</label>
            <input id="cf-token" type="password" value={cfToken} onChange={(e) => setCfToken(e.target.value)} autoComplete="off" />
            <label>
              <input type="checkbox" checked={cfEnabled} onChange={(e) => setCfEnabled(e.target.checked)} /> Очистка включена
            </label>
            <label htmlFor="cf-cap">Лимит картинок в день</label>
            <input id="cf-cap" type="number" min={0} max={200} value={cfCap} onChange={(e) => setCfCap(Number(e.target.value))} />
            <p className="mt">Сегодня обработано: {cfToday}</p>
            <div className="mt">
              <p>Токен: {cfTokenSource}</p>
              <p>
                Очищено сегодня / лимит: {cfToday} / {cfCap}
              </p>
              <p>Ошибок сегодня: {cfErrors}</p>
              <p>
                Ожидают: {cfPending}. С ошибкой: {cfFailed}
              </p>
              <p>Последняя ошибка: {cfLastError ? `${cfLastError}${cfLastErrorAt ? ` · ${cfLastErrorAt}` : ""}` : "нет"}</p>
              <p>Последний успех: {cfLastOkAt ?? "нет"}</p>
            </div>
          </div>
          {message ? <p className="mt">{message}</p> : null}
        </article>
      </IssueFrame>
    </>
  );
}
