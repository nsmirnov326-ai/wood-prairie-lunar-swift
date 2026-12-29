import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";

export const Route = createFileRoute("/admin/status")({
  component: CityStatusPage,
});

type SlotState = "yes" | "no" | "unknown";

type Slot = {
  id: "water" | "power" | "road" | "urgent";
  title: string;
  state: SlotState;
  line: string;
  mode: "auto" | "manual";
  modeLabel: string;
  pinned: boolean;
  expired: boolean;
  expiresAt: string | null;
  updatedAt: string | null;
  automatic: { state: SlotState; line: string; updatedAt: string | null };
};

type Status = {
  updatedAt: string | null;
  slots: Slot[];
  urgent: Slot;
};

const STATE_LABEL: Record<SlotState, string> = {
  yes: "Есть сообщение",
  no: "Спокойно",
  unknown: "Нет данных",
};

function formatWhen(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("ru-RU", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Moscow",
  });
}

function CityStatusPage() {
  const [data, setData] = useState<Status | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const [drafts, setDrafts] = useState<Record<string, { state: SlotState; line: string }>>({});

  function apply(next: Status) {
    setData(next);
    const nextDrafts: Record<string, { state: SlotState; line: string }> = {};
    for (const slot of [...next.slots, next.urgent]) {
      nextDrafts[slot.id] = { state: slot.state, line: slot.line };
    }
    setDrafts(nextDrafts);
  }

  async function load() {
    const response = await fetch("/api/admin/status");
    if (!response.ok) throw new Error("load");
    apply((await response.json()) as Status);
  }

  useEffect(() => {
    void load().catch(() => setNote("Статус города сейчас не открывается."));
    // Первая загрузка экрана.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function act(action: string, id: string, extra: Record<string, unknown> = {}) {
    setBusy(id + action);
    setNote("");
    try {
      const response = await fetch("/api/admin/status", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, id, ...extra }),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(payload.error || "act");
      }
      apply((await response.json()) as Status);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      setNote(code === "text" ? "Напишите короткий понятный текст статуса." : "Не удалось сохранить изменение.");
    } finally {
      setBusy("");
    }
  }

  if (!data) {
    return (
      <>
        <div className="admin-head">
          <h1>Сейчас в городе</h1>
        </div>
        <p className="admin-note">{note || "Смотрим, что сейчас на сайте…"}</p>
      </>
    );
  }

  const cards = [...data.slots, data.urgent];

  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Сейчас в городе</h1>
          <p className="admin-muted admin-summary-day">
            Что видно на сайте
            {data.updatedAt ? ` · обновлено ${formatWhen(data.updatedAt)}` : ""}
          </p>
        </div>
        <button
          className="admin-btn-ghost"
          type="button"
          disabled={Boolean(busy)}
          onClick={() => void act("reset", "all")}
        >
          Сбросить устаревший статус
        </button>
      </div>

      <div className="admin-city-status">
        {cards.map((slot) => {
          const draft = drafts[slot.id] ?? { state: slot.state, line: slot.line };
          return (
            <article key={slot.id} className={`admin-city-card ${slot.state === "yes" ? "on" : ""}`}>
              <div className="admin-city-card-top">
                <div>
                  <h2>{slot.title}</h2>
                  <p className="admin-muted">
                    {slot.modeLabel}
                    {slot.updatedAt ? ` · ${formatWhen(slot.updatedAt)}` : ""}
                    {slot.pinned ? " · сбор лент не перезапишет" : ""}
                  </p>
                </div>
                <span className={`admin-badge ${slot.pinned ? "hidden" : slot.mode === "manual" ? "expired" : "active"}`}>
                  {slot.pinned ? "Срочно" : slot.mode === "manual" ? "Вручную" : "Авто"}
                </span>
              </div>
              <p className="admin-city-now">{slot.line || "Сейчас на сайте нет текста."}</p>
              {slot.mode === "manual" && slot.automatic.line ? (
                <p className="admin-muted">Автоматически сейчас: {slot.automatic.line}</p>
              ) : null}
              <label className="admin-field">
                <span>Состояние</span>
                <select
                  value={draft.state}
                  onChange={(event) =>
                    setDrafts((current) => ({
                      ...current,
                      [slot.id]: { ...draft, state: event.target.value as SlotState },
                    }))
                  }
                >
                  <option value="yes">{STATE_LABEL.yes}</option>
                  <option value="no">{STATE_LABEL.no}</option>
                  <option value="unknown">{STATE_LABEL.unknown}</option>
                </select>
              </label>
              <label className="admin-field">
                <span>Текст на сайте</span>
                <textarea
                  value={draft.line}
                  onChange={(event) =>
                    setDrafts((current) => ({
                      ...current,
                      [slot.id]: { ...draft, line: event.target.value },
                    }))
                  }
                />
              </label>
              <div className="admin-city-actions">
                <button
                  className="admin-btn"
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void act("save", slot.id, { state: draft.state, line: draft.line, pinned: slot.pinned })}
                >
                  Сохранить
                </button>
                {slot.pinned ? (
                  <button
                    className="admin-btn-ghost"
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => void act("unpin", slot.id)}
                  >
                    Снять закрепление
                  </button>
                ) : (
                  <button
                    className="admin-btn-ghost"
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() =>
                      void act("save", slot.id, { state: draft.state, line: draft.line || slot.line, pinned: true })
                    }
                  >
                    Закрепить срочно
                  </button>
                )}
                <button
                  className="admin-btn-ghost"
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void act("reset", slot.id)}
                >
                  Сбросить к автоматическому
                </button>
              </div>
            </article>
          );
        })}
      </div>
      {note ? <p className="admin-error">{note}</p> : null}
    </>
  );
}
