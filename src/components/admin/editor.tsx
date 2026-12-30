import { useEffect, useMemo, useState } from "react";
import { formatMoscowCleanedAt } from "@/lib/photos/persist";
import { previewDocument } from "./preview.ts";

export type EditorValue = {
  id?: string;
  title: string;
  lead: string;
  body: string;
  category: string;
  image: string | null;
  sourceTitle: string;
  manual: boolean;
  eventDate?: string;
  eventTime?: string;
  venue?: string;
  address?: string;
  price?: string;
  organizerUrl?: string;
  zhkhKind?: string;
  places?: string;
  statusLabel?: string;
  statusReason?: string | null;
  photoLabel?: string;
  hiddenReason?: string | null;
  status?: string;
  imageOriginal?: string | null;
  imageClean?: string | null;
  imageShow?: "clean" | "original";
  imageCleanState?: string | null;
  imageCleanedAt?: string | null;
  imageCleanNote?: string | null;
};

export function AdminEditor({
  initial,
  mode,
}: {
  initial: EditorValue;
  mode: "new" | "edit";
}) {
  const [title, setTitle] = useState(initial.title);
  const [lead, setLead] = useState(initial.lead);
  const [body, setBody] = useState(initial.body);
  const [category, setCategory] = useState(
    initial.category === "afisha" || initial.category === "zhkh" ? initial.category : "news",
  );
  const [eventDate, setEventDate] = useState(initial.eventDate ?? "");
  const [eventTime, setEventTime] = useState(initial.eventTime ?? "");
  const [venue, setVenue] = useState(initial.venue ?? "");
  const [address, setAddress] = useState(initial.address ?? "");
  const [price, setPrice] = useState(initial.price ?? "");
  const [organizerUrl, setOrganizerUrl] = useState(initial.organizerUrl ?? "");
  const [zhkhKind, setZhkhKind] = useState(initial.zhkhKind || "water");
  const [places, setPlaces] = useState(initial.places ?? "");
  const [image, setImage] = useState<string | null>(initial.image);
  const [file, setFile] = useState<File | null>(null);
  const [localUrl, setLocalUrl] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [hiddenReason, setHiddenReason] = useState(initial.hiddenReason ?? null);
  const [status, setStatus] = useState(initial.status ?? "");
  const [statusLabel, setStatusLabel] = useState(initial.statusLabel ?? "");
  const [statusReason, setStatusReason] = useState(initial.statusReason ?? null);
  const [imageOriginal, setImageOriginal] = useState(initial.imageOriginal ?? null);
  const [imageClean, setImageClean] = useState(initial.imageClean ?? null);
  const [imageShow, setImageShow] = useState<"clean" | "original">(initial.imageShow === "original" ? "original" : "clean");
  const [imageCleanState, setImageCleanState] = useState(initial.imageCleanState ?? null);
  const [imageCleanedAt, setImageCleanedAt] = useState(initial.imageCleanedAt ?? null);
  const [imageCleanNote, setImageCleanNote] = useState(initial.imageCleanNote ?? null);
  const [photoBusy, setPhotoBusy] = useState("");
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareZoom, setCompareZoom] = useState<"original" | "clean" | null>(null);

  useEffect(() => {
    return () => {
      if (localUrl) URL.revokeObjectURL(localUrl);
    };
  }, [localUrl]);

  const previewImage = localUrl || image;
  const showCompare =
    mode === "edit" &&
    !file &&
    Boolean(initial.id) &&
    imageCleanState === "ok" &&
    Boolean(imageOriginal) &&
    Boolean(imageClean);
  const srcDoc = useMemo(
    () =>
      previewDocument({
        title,
        lead,
        body,
        category,
        image: previewImage,
        sourceTitle: initial.sourceTitle,
        manual: initial.manual || mode === "new",
        eventDate,
        eventTime,
        venue,
        address,
        price,
        organizerUrl,
        zhkhKind,
        places,
      }),
    [title, lead, body, category, previewImage, initial.sourceTitle, initial.manual, mode, eventDate, eventTime, venue, address, price, organizerUrl, zhkhKind, places],
  );

  function takeFile(next: File | undefined) {
    if (!next) return;
    if (next.size > 10_000_000) {
      setNote("Файл больше 10 МБ.");
      return;
    }
    if (localUrl) URL.revokeObjectURL(localUrl);
    setFile(next);
    setLocalUrl(URL.createObjectURL(next));
    setNote("");
  }

  async function upload(): Promise<string | null> {
    if (!file) return image;
    const form = new FormData();
    form.set("file", file);
    const response = await fetch("/api/admin/photo", { method: "POST", body: form });
    const data = (await response.json()) as { url?: string; error?: string };
    if (!response.ok || !data.url) throw new Error(data.error || "Фото не сохранилось.");
    return data.url;
  }

  async function save() {
    setBusy(true);
    setNote("");
    try {
      const imageUrl = await upload();
      const response = await fetch(mode === "new" ? "/api/admin/post" : "/api/admin/edit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: initial.id,
          headline: title,
          lead,
          body,
          category,
          imageUrl: imageUrl ?? "",
          eventDate,
          eventTime,
          venue,
          address,
          price,
          organizerUrl,
          zhkhKind,
          places,
        }),
      });
      const data = (await response.json()) as { id?: string; error?: string };
      if (!response.ok) {
        throw new Error(
          data.error === "store"
            ? "Нужна база архива."
            : data.error === "date"
              ? "Для афиши нужна дата события."
              : data.error === "link"
                ? "Ссылка на организатора должна начинаться с http."
                : "Не сохранилось.",
        );
      }
      location.href = "/admin/posts";
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Не сохранилось.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!initial.id) return;
    if (!confirm("Удалить публикацию навсегда? Она не вернётся после следующего сбора.")) return;
    const response = await fetch("/api/admin/delete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: initial.id }),
    });
    if (response.ok) location.href = "/admin/posts";
    else setNote("Удалить не вышло.");
  }

  async function reloadPhoto() {
    if (!initial.id) return;
    const fresh = await fetch(`/api/admin/posts?id=${encodeURIComponent(initial.id)}`);
    if (!fresh.ok) throw new Error("reload");
    const data = (await fresh.json()) as {
      item: {
        image: string | null;
        photoLabel: string;
        imageOriginal: string | null;
        imageClean: string | null;
        imageShow: "clean" | "original";
        imageCleanState: string | null;
        imageCleanedAt: string | null;
        imageCleanNote: string | null;
      };
    };
    setImage(data.item.image);
    setImageOriginal(data.item.imageOriginal);
    setImageClean(data.item.imageClean);
    setImageShow(data.item.imageShow === "original" ? "original" : "clean");
    setImageCleanState(data.item.imageCleanState);
    setImageCleanedAt(data.item.imageCleanedAt);
    setImageCleanNote(data.item.imageCleanNote);
  }

  async function photoAct(action: "show" | "retry", extra: Record<string, unknown> = {}) {
    if (!initial.id) return;
    setPhotoBusy(action);
    setNote("");
    try {
      const response = await fetch("/api/admin/photos", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, id: initial.id, ...extra }),
      });
      if (!response.ok) throw new Error("photo");
      await reloadPhoto();
    } catch {
      setNote(action === "retry" ? "Повторить обработку сейчас не получилось." : "Не удалось переключить кадр.");
    } finally {
      setPhotoBusy("");
    }
  }

  async function setVisibility(hidden: boolean) {
    if (!initial.id) return;
    setBusy(true);
    setNote("");
    try {
      const response = await fetch("/api/admin/posts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "visibility", id: initial.id, hidden }),
      });
      if (!response.ok) throw new Error("visibility");
      const fresh = await fetch(`/api/admin/posts?id=${encodeURIComponent(initial.id)}`);
      if (!fresh.ok) throw new Error("reload");
      const data = (await fresh.json()) as {
        item: { hiddenReason: string | null; status: string; statusLabel: string; statusReason: string | null };
      };
      setHiddenReason(data.item.hiddenReason);
      setStatus(data.item.status);
      setStatusLabel(data.item.statusLabel);
      setStatusReason(data.item.statusReason);
    } catch {
      setNote(hidden ? "Скрыть публикацию сейчас не получилось." : "Вернуть публикацию на сайт сейчас не получилось.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-editor">
      <div className="admin-bar">
        <div>
          <a href="/admin/posts">← К списку публикаций</a>
          <span className="admin-muted">
            {" "}
            · {mode === "new" ? "Новая новость" : statusLabel || initial.statusLabel || "Статус неизвестен"}
            {mode === "edit" && (statusReason ?? initial.statusReason) ? ` · ${statusReason ?? initial.statusReason}` : ""}
            {mode === "edit" && initial.photoLabel ? ` · ${initial.photoLabel}` : ""}
          </span>
        </div>
        <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          {mode === "edit" && hiddenReason === "admin" ? (
            <button className="admin-btn-ghost" type="button" disabled={busy} onClick={() => void setVisibility(false)}>
              Вернуть на сайт
            </button>
          ) : null}
          {mode === "edit" && hiddenReason !== "admin" && (status === "published" || initial.status === "published") ? (
            <button className="admin-btn-ghost" type="button" disabled={busy} onClick={() => void setVisibility(true)}>
              Скрыть временно
            </button>
          ) : null}
          {mode === "edit" ? (
            <button className="admin-btn-danger" type="button" onClick={() => void remove()}>
              Удалить
            </button>
          ) : null}
          <button className="admin-btn" type="button" disabled={busy} onClick={() => void save()}>
            {mode === "new" ? "Опубликовать" : "Сохранить"}
          </button>
        </div>
      </div>
      <div className="admin-split">
        <div className="admin-pane form">
          <div className="admin-card" style={{ width: "100%" }}>
            <label className="admin-field">
              <span>Заголовок · {title.length}</span>
              <input className="admin-title-input" value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label className="admin-field">
              <span>Подпись / лид</span>
              <textarea value={lead} onChange={(e) => setLead(e.target.value)} rows={3} />
            </label>
            <div className="admin-switch" role="tablist" aria-label="Тип материала">
              {[
                ["news", "Новость"],
                ["afisha", "Афиша"],
                ["zhkh", "ЖКХ"],
              ].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={category === id}
                  className={category === id ? "on" : ""}
                  onClick={() => setCategory(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            {category === "afisha" ? (
              <div className="admin-desk-grid">
                <label className="admin-field">
                  <span>Дата события</span>
                  <input type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} />
                </label>
                <label className="admin-field">
                  <span>Время</span>
                  <input type="time" value={eventTime} onChange={(e) => setEventTime(e.target.value)} />
                </label>
                <label className="admin-field">
                  <span>Площадка</span>
                  <input value={venue} onChange={(e) => setVenue(e.target.value)} />
                </label>
                <label className="admin-field">
                  <span>Адрес</span>
                  <input value={address} onChange={(e) => setAddress(e.target.value)} />
                </label>
                <label className="admin-field">
                  <span>Цена</span>
                  <input value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Бесплатно или 500 ₽" />
                </label>
                <label className="admin-field">
                  <span>Ссылка на организатора</span>
                  <input value={organizerUrl} onChange={(e) => setOrganizerUrl(e.target.value)} placeholder="https://" />
                </label>
              </div>
            ) : null}
            {category === "zhkh" ? (
              <div className="admin-desk-grid">
                <label className="admin-field">
                  <span>Улицы и адреса</span>
                  <input value={places} onChange={(e) => setPlaces(e.target.value)} />
                </label>
                <label className="admin-field">
                  <span>Тип события</span>
                  <select value={zhkhKind} onChange={(e) => setZhkhKind(e.target.value)}>
                    <option value="water">Вода</option>
                    <option value="heat">Тепло</option>
                    <option value="power">Свет</option>
                    <option value="clean">Уборка</option>
                  </select>
                </label>
              </div>
            ) : null}
            <div className="admin-field">
              <span>Фотография</span>
              {previewImage ? (
                <div className="admin-photo-row">
                  <img src={previewImage} alt="" />
                  <label className="admin-btn-ghost" style={{ display: "inline-flex", alignItems: "center" }}>
                    Заменить файл
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      hidden
                      onChange={(e) => takeFile(e.target.files?.[0])}
                    />
                  </label>
                  <button
                    className="admin-btn-ghost"
                    type="button"
                    onClick={() => {
                      setFile(null);
                      setImage(null);
                      if (localUrl) URL.revokeObjectURL(localUrl);
                      setLocalUrl(null);
                    }}
                  >
                    Убрать
                  </button>
                </div>
              ) : (
                <label
                  className={drag ? "admin-drop on" : "admin-drop"}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDrag(true);
                  }}
                  onDragLeave={() => setDrag(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDrag(false);
                    takeFile(e.dataTransfer.files[0]);
                  }}
                >
                  Перетащите фото сюда или выберите файл
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    hidden
                    onChange={(e) => takeFile(e.target.files?.[0])}
                  />
                </label>
              )}
              {showCompare ? (
                <div className="admin-editor-compare">
                  {imageCleanedAt || imageCleanNote ? (
                    <p className="admin-photo-meta">
                      {imageCleanedAt ? `Обработано ${formatMoscowCleanedAt(imageCleanedAt)}` : null}
                      {imageCleanedAt && imageCleanNote ? " · " : null}
                      {imageCleanNote}
                    </p>
                  ) : null}
                  <div className="admin-photo-pair">
                    <button
                      type="button"
                      className="admin-photo-shot"
                      onClick={() => {
                        setCompareZoom(null);
                        setCompareOpen(true);
                      }}
                    >
                      <span>До (оригинал)</span>
                      {imageOriginal ? <img src={imageOriginal} alt="До (оригинал)" /> : <em>Нет кадра</em>}
                    </button>
                    <button
                      type="button"
                      className="admin-photo-shot"
                      onClick={() => {
                        setCompareZoom(null);
                        setCompareOpen(true);
                      }}
                    >
                      <span>После (обработано)</span>
                      {imageClean ? <img src={imageClean} alt="После (обработано)" /> : <em>Ещё нет</em>}
                    </button>
                  </div>
                  <div className="admin-photo-actions">
                    <div className="admin-switch admin-photo-toggle">
                      <button
                        type="button"
                        className={imageShow === "clean" ? "on" : undefined}
                        disabled={photoBusy === "show"}
                        onClick={() => void photoAct("show", { show: "clean" })}
                      >
                        Чистое
                      </button>
                      <button
                        type="button"
                        className={imageShow === "original" ? "on" : undefined}
                        disabled={photoBusy === "show"}
                        onClick={() => void photoAct("show", { show: "original" })}
                      >
                        Оригинал
                      </button>
                    </div>
                    <button
                      className="admin-btn-ghost"
                      type="button"
                      disabled={photoBusy === "retry"}
                      onClick={() => void photoAct("retry")}
                    >
                      Повторить обработку
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
            <label className="admin-field">
              <span>Основной текст</span>
              <textarea className="body" value={body} onChange={(e) => setBody(e.target.value)} />
            </label>
            {mode === "edit" ? (
              <p className="admin-note">
                Временное скрытие убирает материал с сайта и оставляет его в админке. Вернуть можно одним нажатием.
              </p>
            ) : null}
            {note ? <p className="admin-error">{note}</p> : null}
          </div>
        </div>
        <div className="admin-pane preview">
          <p className="admin-preview-label">ПРЕВЬЮ КАК НА САЙТЕ</p>
          <iframe className="admin-preview-frame" title="Превью публикации" srcDoc={srcDoc} />
        </div>
      </div>
      {compareOpen ? (
        <div
          className="admin-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Сравнение фото"
          onClick={() => {
            setCompareOpen(false);
            setCompareZoom(null);
          }}
        >
          <div className={`admin-card admin-photo-compare${compareZoom ? " is-zoomed" : ""}`} onClick={(event) => event.stopPropagation()}>
            <div className="admin-head">
              <h2>До / После</h2>
              <button
                className="admin-btn-ghost"
                type="button"
                onClick={() => {
                  setCompareOpen(false);
                  setCompareZoom(null);
                }}
              >
                Закрыть
              </button>
            </div>
            {imageCleanedAt || imageCleanNote ? (
              <p className="admin-photo-meta">
                {imageCleanedAt ? `Обработано ${formatMoscowCleanedAt(imageCleanedAt)}` : null}
                {imageCleanedAt && imageCleanNote ? " · " : null}
                {imageCleanNote}
              </p>
            ) : null}
            <div className={`admin-photo-pair large${compareZoom ? " zoomed" : ""}`}>
              <figure className={compareZoom === "clean" ? "is-hidden" : undefined}>
                <figcaption>До</figcaption>
                {imageOriginal ? (
                  <button
                    type="button"
                    className="admin-photo-zoom"
                    onClick={() => setCompareZoom(compareZoom === "original" ? null : "original")}
                  >
                    <img
                      className={compareZoom === "original" ? "is-zoom" : undefined}
                      src={imageOriginal}
                      alt="До, оригинал крупно"
                    />
                  </button>
                ) : (
                  <p className="admin-note">Оригинала нет</p>
                )}
              </figure>
              <figure className={compareZoom === "original" ? "is-hidden" : undefined}>
                <figcaption>После</figcaption>
                {imageClean ? (
                  <button
                    type="button"
                    className="admin-photo-zoom"
                    onClick={() => setCompareZoom(compareZoom === "clean" ? null : "clean")}
                  >
                    <img
                      className={compareZoom === "clean" ? "is-zoom" : undefined}
                      src={imageClean}
                      alt="После, обработано крупно"
                    />
                  </button>
                ) : (
                  <p className="admin-note">Обработанного кадра ещё нет</p>
                )}
              </figure>
            </div>
            <p className="admin-muted admin-photo-zoom-hint">
              {compareZoom ? "Нажмите на кадр ещё раз, чтобы вернуть сравнение." : "Нажмите на кадр, чтобы открыть его крупно."}
            </p>
            <div className="admin-photo-actions">
              <div className="admin-switch admin-photo-toggle">
                <button
                  type="button"
                  className={imageShow === "clean" ? "on" : undefined}
                  disabled={photoBusy === "show"}
                  onClick={() => void photoAct("show", { show: "clean" })}
                >
                  Показать чистое
                </button>
                <button
                  type="button"
                  className={imageShow === "original" ? "on" : undefined}
                  disabled={photoBusy === "show"}
                  onClick={() => void photoAct("show", { show: "original" })}
                >
                  Показать оригинал
                </button>
              </div>
              <button
                className="admin-btn-ghost"
                type="button"
                disabled={photoBusy === "retry"}
                onClick={() => void photoAct("retry")}
              >
                Повторить обработку
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
