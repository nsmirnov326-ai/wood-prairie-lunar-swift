import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { AD_SLOTS, AD_STATUS_LABEL, type AdPlace, type AdStatus } from "@/lib/ad-slots-view";

export const Route = createFileRoute("/admin/ads")({
  component: AdsAdminPage,
});

type Item = {
  id: string;
  slot: AdPlace;
  slotLabel: string;
  imageUrl: string;
  link: string;
  headline: string;
  mark: string;
  active: boolean;
  startsOn: string | null;
  endsOn: string | null;
  status: AdStatus;
};

type Draft = {
  id?: string;
  slot: AdPlace;
  headline: string;
  imageUrl: string;
  link: string;
  mark: string;
  startsOn: string;
  endsOn: string;
  active: boolean;
};

const EMPTY: Draft = {
  slot: "header",
  headline: "",
  imageUrl: "",
  link: "",
  mark: "Реклама",
  startsOn: "",
  endsOn: "",
  active: true,
};

function datesLabel(item: { startsOn: string | null; endsOn: string | null }): string {
  if (!item.startsOn && !item.endsOn) return "без срока";
  if (item.startsOn && item.endsOn) return `${item.startsOn} — ${item.endsOn}`;
  if (item.startsOn) return `с ${item.startsOn}`;
  return `до ${item.endsOn}`;
}

function errorText(code: string | undefined): string {
  if (code === "image") return "Нужен файл баннера: jpg, png или webp.";
  if (code === "link") return "Ссылка не подходит. Укажите адрес сайта (например, site.ru) или ник Telegram через @.";
  if (code === "date") return "Проверьте даты показа.";
  if (code === "slot") return "Выберите место на сайте.";
  if (code === "store") return "Нужна база архива.";
  return "Не сохранилось.";
}

function AdsAdminPage() {
  const [items, setItems] = useState<Item[]>([]);
  const [note, setNote] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState("");

  async function load() {
    const response = await fetch("/api/admin/ads");
    if (!response.ok) throw new Error("load");
    const data = (await response.json()) as { items?: Item[] };
    setItems(data.items ?? []);
    setLoaded(true);
  }

  useEffect(() => {
    void load().catch(() => {
      setLoaded(true);
      setNote("Список рекламы сейчас не открывается.");
    });
  }, []);

  async function act(action: string, id: string) {
    setBusy(id + action);
    setNote("");
    try {
      const response = await fetch("/api/admin/ads", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, id }),
      });
      if (!response.ok) throw new Error("act");
      await load();
    } catch {
      setNote("Не удалось сохранить изменение.");
    } finally {
      setBusy("");
    }
  }

  if (draft) {
    return (
      <AdEditor
        initial={draft}
        onClose={() => setDraft(null)}
        onSaved={async () => {
          await load();
          setDraft(null);
        }}
      />
    );
  }

  return (
    <>
      <div className="admin-head">
        <h1>Реклама</h1>
        <button className="admin-btn" type="button" onClick={() => setDraft({ ...EMPTY })}>
          Новая реклама
        </button>
      </div>
      <p className="admin-note">Три места на сайте: шапка, лента новостей и боковая колонка. Пустой слот на сайте не показывается.</p>
      {!loaded ? <p className="admin-note">Загружаем рекламу…</p> : null}
      {loaded && !items.length ? <p className="admin-note">Пока нет рекламных публикаций.</p> : null}
      <div className="admin-ads">
        {items.map((item) => (
          <article className="admin-ad" key={item.id}>
            <div className="admin-ad-top">
              {item.imageUrl ? <img className="admin-ad-thumb" src={item.imageUrl} alt="" /> : <span className="admin-ad-thumb" />}
              <div>
                <p className="admin-muted">{item.slotLabel}</p>
                <h2>{item.headline || "Баннер без подписи"}</h2>
                <p className="admin-muted">{datesLabel(item)}</p>
              </div>
              <span className={`admin-badge ${item.status}`}>{AD_STATUS_LABEL[item.status]}</span>
            </div>
            {item.mark ? <p className="admin-ad-mark">{item.mark}</p> : null}
            <div className="admin-classified-actions">
              <button
                className="admin-btn-ghost"
                type="button"
                disabled={busy === item.id + (item.active ? "pause" : "resume")}
                onClick={() => void act(item.active ? "pause" : "resume", item.id)}
              >
                {item.active ? "Пауза" : "Вкл"}
              </button>
              <button
                className="admin-btn-ghost"
                type="button"
                onClick={() =>
                  setDraft({
                    id: item.id,
                    slot: item.slot,
                    headline: item.headline,
                    imageUrl: item.imageUrl,
                    link: item.link,
                    mark: item.mark,
                    startsOn: item.startsOn ?? "",
                    endsOn: item.endsOn ?? "",
                    active: item.active,
                  })
                }
              >
                Редактировать
              </button>
              <button
                className="admin-btn-danger"
                type="button"
                onClick={() => {
                  if (!confirm("Удалить эту рекламу?")) return;
                  void act("delete", item.id);
                }}
              >
                Удалить
              </button>
            </div>
          </article>
        ))}
      </div>
      {note ? <p className="admin-error">{note}</p> : null}
    </>
  );
}

function AdEditor({
  initial,
  onClose,
  onSaved,
}: {
  initial: Draft;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [slot, setSlot] = useState<AdPlace>(initial.slot);
  const [headline, setHeadline] = useState(initial.headline);
  const [imageUrl, setImageUrl] = useState(initial.imageUrl);
  const [link, setLink] = useState(initial.link);
  const [mark, setMark] = useState(initial.mark);
  const [startsOn, setStartsOn] = useState(initial.startsOn);
  const [endsOn, setEndsOn] = useState(initial.endsOn);
  const [active, setActive] = useState(initial.active);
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

  const previewImage = localUrl || imageUrl;
  const slotInfo = useMemo(() => AD_SLOTS.find((item) => item.id === slot), [slot]);
  const slotLabel = slotInfo?.label ?? slot;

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

  async function upload(): Promise<string> {
    if (!file) return imageUrl;
    const form = new FormData();
    form.set("file", file);
    const response = await fetch("/api/admin/photo", { method: "POST", body: form });
    const data = (await response.json()) as { url?: string; error?: string };
    if (!response.ok || !data.url) throw new Error(data.error || "Баннер не сохранился.");
    return data.url;
  }

  async function save() {
    setBusy(true);
    setNote("");
    try {
      const savedImage = await upload();
      const response = await fetch("/api/admin/ads", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "save",
          id: initial.id,
          slot,
          headline,
          imageUrl: savedImage,
          link,
          mark,
          startsOn,
          endsOn,
          active,
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(errorText(data.error));
      await onSaved();
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Не сохранилось.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-ad-editor">
      <div className="admin-head">
        <div>
          <button className="admin-btn-ghost" type="button" onClick={onClose}>
            ← К списку рекламы
          </button>
          <h1>{initial.id ? "Редактировать рекламу" : "Новая реклама"}</h1>
        </div>
        <button className="admin-btn" type="button" disabled={busy} onClick={() => void save()}>
          Сохранить
        </button>
      </div>
      {note ? (
        <p className="admin-error admin-ad-topnote" role="alert">
          {note}
        </p>
      ) : null}
      <div className="admin-split admin-ad-split">
        <div className="admin-pane form">
          <div className="admin-card" style={{ width: "100%" }}>
            <label className="admin-field">
              <span>Место на сайте</span>
              <select value={slot} onChange={(e) => setSlot(e.target.value as AdPlace)}>
                {AD_SLOTS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
              {slotInfo ? (
                <p className="admin-ad-format">
                  Формат фото: <b>{slotInfo.ratio}</b>. {slotInfo.hint}.
                </p>
              ) : null}
            </label>
            <label className="admin-field">
              <span>Заголовок или короткая подпись</span>
              <input value={headline} onChange={(e) => setHeadline(e.target.value)} maxLength={140} />
            </label>
            <div className="admin-field">
              <span>Баннер · только файл (до 10 МБ, jpg, png, webp)</span>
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
                  Перетащите баннер сюда или выберите файл jpg, png или webp (до 10 МБ)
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
              <span>Ссылка перехода</span>
              <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="site.ru, t.me/канал или @канал" />
            </label>
            <label className="admin-field">
              <span>Маркировка рекламы</span>
              <input
                value={mark}
                onChange={(e) => setMark(e.target.value)}
                placeholder="Реклама · erid / рекламодатель"
                maxLength={160}
              />
            </label>
            <div className="admin-desk-grid">
              <label className="admin-field">
                <span>Начало показа</span>
                <input type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
              </label>
              <label className="admin-field">
                <span>Конец показа</span>
                <input type="date" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />
              </label>
            </div>
            <div className="admin-switch admin-ad-toggle" role="group" aria-label="Показ рекламы">
              <button type="button" className={active ? "on" : ""} onClick={() => setActive(true)}>
                Вкл
              </button>
              <button type="button" className={!active ? "on" : ""} onClick={() => setActive(false)}>
                Пауза
              </button>
            </div>
            {note ? <p className="admin-error">{note}</p> : null}
          </div>
        </div>
        <div className="admin-pane preview">
          <p className="admin-preview-label">ПРЕВЬЮ · {slotLabel.toUpperCase()}</p>
          <AdPreview slot={slot} image={previewImage} headline={headline} mark={mark} link={link} active={active} />
        </div>
      </div>
    </div>
  );
}

function AdPreview({
  slot,
  image,
  headline,
  mark,
  link,
  active,
}: {
  slot: AdPlace;
  image: string;
  headline: string;
  mark: string;
  link: string;
  active: boolean;
}) {
  const banner = image ? (
    <div className="admin-ad-banner">
      <span className="admin-ad-banner-media">
        <img src={image} alt={headline} />
      </span>
      {headline ? <p>{headline}</p> : null}
      <small>{mark.trim() || "Реклама"}</small>
    </div>
  ) : (
    <p className="admin-ad-empty">На сайте в этом месте ничего не будет, пока нет баннера.</p>
  );
  return (
    <div className={`admin-ad-preview slot-${slot}`}>
      <div className="admin-ad-paper">
        <p className="admin-ad-paper-brand">Красноармейск Сегодня</p>
        {slot === "header" ? banner : null}
        <div className="admin-ad-paper-grid">
          <div>
            <article>
              <p className="admin-muted">Новости</p>
              <h3>Во дворе починили фонарь</h3>
            </article>
            {slot === "feed" ? banner : null}
            <article>
              <p className="admin-muted">ЖКХ</p>
              <h3>На Чкалова проверят теплосеть</h3>
            </article>
          </div>
          <aside>
            <h3>Сейчас в городе</h3>
            <p>Вода, свет и дороги без происшествий.</p>
            {slot === "side" ? banner : null}
          </aside>
        </div>
      </div>
      <p className="admin-muted">
        {active ? "Показ включён." : "Сейчас пауза: на сайте слот пустой."}
        {link ? ` Переход: ${link}` : ""}
      </p>
    </div>
  );
}
