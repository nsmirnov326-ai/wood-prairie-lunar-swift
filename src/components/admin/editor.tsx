import { useEffect, useMemo, useState } from "react";
import { previewDocument } from "./preview";

export type EditorValue = {
  id?: string;
  title: string;
  lead: string;
  body: string;
  category: string;
  image: string | null;
  sourceTitle: string;
  manual: boolean;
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
  const [category, setCategory] = useState(initial.category || "news");
  const [image, setImage] = useState<string | null>(initial.image);
  const [file, setFile] = useState<File | null>(null);
  const [localUrl, setLocalUrl] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    return () => {
      if (localUrl) URL.revokeObjectURL(localUrl);
    };
  }, [localUrl]);

  const previewImage = localUrl || image;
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
      }),
    [title, lead, body, category, previewImage, initial.sourceTitle, initial.manual, mode],
  );

  function takeFile(next: File | undefined) {
    if (!next) return;
    if (next.size > 2_500_000) {
      setNote("Файл больше 2,5 МБ.");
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
        }),
      });
      const data = (await response.json()) as { id?: string; error?: string };
      if (!response.ok) throw new Error(data.error === "store" ? "Нужна база архива." : "Не сохранилось.");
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

  return (
    <div className="admin-editor">
      <div className="admin-bar">
        <div>
          <a href="/admin/posts">← К списку публикаций</a>
          <span className="admin-muted"> · {mode === "new" ? "Новая новость" : "Опубликовано"}</span>
        </div>
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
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
            <label className="admin-field">
              <span>Рубрика</span>
              <select value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="news">Новости</option>
                <option value="zhkh">ЖКХ</option>
                <option value="transport">Транспорт</option>
                <option value="afisha">Афиша</option>
              </select>
            </label>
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
            </div>
            <label className="admin-field">
              <span>Основной текст</span>
              <textarea className="body" value={body} onChange={(e) => setBody(e.target.value)} />
            </label>
            {note ? <p className="admin-error">{note}</p> : null}
          </div>
        </div>
        <div className="admin-pane preview">
          <p className="admin-preview-label">ПРЕВЬЮ КАК НА САЙТЕ</p>
          <iframe className="admin-preview-frame" title="Превью публикации" srcDoc={srcDoc} />
        </div>
      </div>
    </div>
  );
}
