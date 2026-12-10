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
  async function save(resetPrompt = false) {
    const response = await fetch("/api/admin/settings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt: resetPrompt ? undefined : prompt, apiKey, resetPrompt }),
    });
    if (!response.ok) {
      setMessage("Не сохранилось.");
      return;
    }
    const data = (await response.json()) as { prompt: string; keyState: "задан" | "не задан"; keyMask: string | null };
    setPrompt(data.prompt);
    setKeyState(data.keyState);
    setKeyMask(data.keyMask);
    setApiKey("");
    setMessage(resetPrompt ? "Промпт сброшен." : "Сохранено.");
  }
  if (!settings) {
    return (
      <>
        <style>{css}</style>
        <IssueFrame pages={pages} homeHash={false}>
          <article className="pg">
            <h1>Нужен вход</h1>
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
            <label htmlFor="prompt">Системный промпт</label>
            <textarea id="prompt" rows={16} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
            <label htmlFor="key">Новый ключ DeepSeek</label>
            <input id="key" type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} autoComplete="off" />
            <button className="btn" type="button" onClick={() => void save(false)}>
              Сохранить
            </button>{" "}
            <button className="btn" type="button" onClick={() => void save(true)}>
              Сбросить к стандартному
            </button>
          </div>
          {message ? <p className="mt">{message}</p> : null}
        </article>
      </IssueFrame>
    </>
  );
}
