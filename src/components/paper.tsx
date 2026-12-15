import { createContext, useContext, useEffect, useState, type CSSProperties } from "react";
import type { EventView, NewsView, OutageView, PageBundle } from "@/lib/digest-view";
import { eventMeta } from "@/lib/digest-view";
import { GATE_SVG, MARK_PATH, iconPath, type PaperIcon } from "@/components/paper-mark";

const SECTIONS = ["home", "news", "zhkh", "transport", "afisha", "ads", "info"] as const;
type Section = (typeof SECTIONS)[number];

const NAV: [Section, string, PaperIcon][] = [
  ["news", "Новости", "news"],
  ["zhkh", "ЖКХ", "home"],
  ["transport", "Транспорт", "bus"],
  ["afisha", "Афиша", "cal"],
  ["ads", "Объявления", "note"],
  ["info", "Справочник", "book"],
];

const NOTES = [
  "Перед отключением воды закройте краны — и не забудьте про стиральную машину.",
  "Мутная вода после включения — дайте ей стечь пару минут.",
  "При аварии звоните в диспетчерскую: номер на двери подъезда. В беде — 112.",
];

const ROUTES: { num: string; title: string; note: string; stops: string }[] = [
  {
    num: "21",
    title: "Центр — Заречье",
    note: "Остановка «Московские ворота» на время ремонта — у проспекта, на сто метров ближе к центру",
    stops: "Вокзал 6:40 · Центр 6:48 · Московские ворота 6:55 · Заречье 7:10. Далее каждые 20 минут до 22:00.",
  },
  {
    num: "35",
    title: "Вокзал — Испытателей",
    note: "Идёт в объезд по Чкалова, рейс дольше на 4–6 минут",
    stops: "Вокзал 6:30 · Чкалова 6:42 · Испытателей 6:55. Интервал 15–20 минут, последний рейс 21:40.",
  },
  {
    num: "7",
    title: "Кольцевой",
    note: "Без изменений",
    stops: "Центр 6:50 · Рынок 7:00 · Школа 7:10 · Центр 7:25. Круг около 35 минут, до 21:30.",
  },
  {
    num: "12",
    title: "Маршрутка",
    note: "Последний рейс теперь в 22:10, было 22:30",
    stops: "Вокзал 7:00 · Испытателей 7:15 · Заречье 7:30. Последний от вокзала в 22:10.",
  },
];

const PLACES: [string, string, string, string, PaperIcon][] = [
  ["Администрация", "ул. Чкалова, 25", "Часы ориентировочно: пн–пт, 9:00–18:00", "#1E3A52", "home"],
  ["МФЦ", "пр-т Испытателей, 7", "Часы ориентировочно: пн–сб, 9:00–20:00", "#B8432F", "note"],
];

const AD_SECTIONS = ["Продам", "Куплю", "Услуги", "Отдам даром", "Работа"];
type Ad = { s: string; x: string; c: string; d?: number };
const AD_SEED: Ad[] = [
  {
    s: "Отдам даром",
    x: "Детская кроватка с матрасом. Самовывоз с Заречной стороны.",
    c: "8 900 ••• •• ••",
  },
  {
    s: "Услуги",
    x: "Репетитор по математике, 5–9 класс. У вас дома или онлайн.",
    c: "8 900 ••• •• ••",
  },
];

function tone(color: string): CSSProperties {
  return { "--c": color } as CSSProperties;
}

function Icon({ name }: { name: PaperIcon }) {
  return (
    <svg className="i" viewBox="0 0 24 24" fillRule="evenodd" aria-hidden="true">
      <path d={iconPath(name)} />
    </svg>
  );
}

const COVERS: Record<string, [string, string]> = {
  water: ["#1E3A52", "Вода"],
  power: ["#9A6B1E", "Свет"],
  road: ["#B8432F", "Дороги"],
  zhkh: ["#1E3A52", "ЖКХ"],
  transport: ["#1E3A52", "Транспорт"],
  afisha: ["#1A2330", "Афиша"],
  news: ["#1E3A52", "Новости"],
};

export function PhotoFrame({
  src,
  section = "news",
  tall = false,
}: {
  src: string | null;
  section?: string;
  tall?: boolean;
}) {
  const [broken, setBroken] = useState(false);
  const cover = COVERS[section] ?? COVERS.news;
  const show = Boolean(src) && !broken;
  return (
    <span className={tall ? "frame tall" : "frame"} style={{ background: cover?.[0] }}>
      {show ? <span className="blur" style={{ backgroundImage: `url(${src})` }} /> : null}
      {show ? <img src={src ?? ""} alt="" onError={() => setBroken(true)} /> : <span className="cover">{cover?.[1]}</span>}
    </span>
  );
}

function Tile({ color, icon, image, section }: { color: string; icon: PaperIcon; image: string | null; section?: string }) {
  if (image) return <PhotoFrame src={image} section={section} />;
  return (
    <span className="tile" style={tone(color)}>
      <Icon name={icon} />
    </span>
  );
}

function outbound(href: string | null, external: boolean) {
  if (!href) return {};
  return {
    href,
    target: external ? "_blank" : undefined,
    rel: external ? "noreferrer" : undefined,
  };
}

const AdminOn = createContext(false);
type Creative = { id: string; imageUrl: string; link: string };
const BoardAds = createContext<Partial<Record<"header" | "feed" | "side", Creative>>>({});

function AdMark({ creative }: { creative: Creative | undefined }) {
  if (!creative) return null;
  const body = (
    <span className="promo">
      <img src={creative.imageUrl} alt="" />
      <small>Реклама</small>
    </span>
  );
  return creative.link ? (
    <a className="promo-link" href={creative.link} target="_blank" rel="noreferrer">
      {body}
    </a>
  ) : (
    body
  );
}

function TearOff({ label }: { label: string }) {
  const match = label.match(/(\p{L}+),\s+(\d+)\s+(\p{L}+)/u);
  const weekday = match?.[1] ?? "";
  const day = match?.[2] ?? "";
  const month = match?.[3] ?? "";
  return (
    <span className="tear" aria-label={label}>
      <small>{weekday}</small>
      <b>{day}</b>
      <small>{month}</small>
    </span>
  );
}

export function AdminEdit({ href }: { href: string }) {
  const admin = useContext(AdminOn);
  if (!admin || !href.startsWith("/")) return null;
  return (
    <a className="x" href={href.includes("#") ? href : `${href}#edit`}>
      Редактировать
    </a>
  );
}

export function AdminDelete({ id, url = "" }: { id: string; url?: string }) {
  const admin = useContext(AdminOn);
  if (!admin) return null;
  return (
    <button
      className="x"
      type="button"
      onClick={() => {
        if (!confirm("Удалить эту публикацию?")) return;
        void fetch("/api/admin/delete", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id, url }),
        }).then(() => location.reload());
      }}
    >
      Удалить
    </button>
  );
}

function Item({ item }: { item: NewsView }) {
  return (
    <div>
      <a className="it" {...outbound(item.href, item.external)}>
      <Tile color={item.color} icon={item.icon} image={item.image} section={item.section} />
      <span>
        <span className="rub">
          {item.kicker}
          {item.when ? `, ${item.when}` : ""}
        </span>
        <h3>{item.title}</h3>
        {item.also ? <span className="mt">{item.also}</span> : null}
      </span>
    </a>
      <AdminEdit href={item.href ?? ""} />
      <AdminDelete id={item.id} url={item.href ?? ""} />
    </div>
  );
}

function FeedAd() {
  const ads = useContext(BoardAds);
  return <AdMark creative={ads.feed} />;
}

function More({
  count,
  shown,
  onMore,
}: {
  count: number;
  shown: number;
  onMore: () => void;
}) {
  if (shown >= count) return null;
  return (
    <p>
      <button className="btn" type="button" onClick={onMore}>
        Показать ещё
      </button>
    </p>
  );
}

function Feed({ items, skip }: { items: NewsView[]; skip?: boolean }) {
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(12);
  const query = q.trim().toLowerCase();
  const list = items.filter((item, index) =>
    query ? `${item.title} ${item.lead}`.toLowerCase().includes(query) : !(skip && index === 0),
  );
  const page = list.slice(0, shown);
  return (
    <div>
      <label className="lb" htmlFor="q">
        Найти в выпуске
      </label>
      <input
        id="q"
        className="sr"
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="например: вода, ворота, двор"
      />
      {page.length ? (
        page.map((item, index) => (
          <span key={item.id}>
            <Item item={item} />
            {index % 6 === 5 ? <FeedAd /> : null}
          </span>
        ))
      ) : (
        <p className="none">
          {query ? "Ничего не нашли. Попробуйте другое слово." : "В лентах пока тихо."}
        </p>
      )}
      <More count={list.length} shown={page.length} onMore={() => setShown((value) => value + 12)} />
    </div>
  );
}

function Side({ pages }: { pages: PageBundle }) {
  const rows: [PaperIcon, string, PageBundle["slots"]["water"], string][] = [
    ["drop", "Вода", pages.slots.water, pages.slots.water.state === "yes" ? "#1E3A52" : "#4A5461"],
    ["bolt", "Свет", pages.slots.power, pages.slots.power.state === "yes" ? "#9A6B1E" : "#4A5461"],
    ["road", "Дороги", pages.slots.road, pages.slots.road.state === "yes" ? "#B8432F" : "#4A5461"],
  ];
  const events = pages.events.slice(0, 2);
  return (
    <aside className="side">
      <div className="box">
        <h3>Сейчас в городе</h3>
        {rows.map(([icon, title, slot, color]) => (
          <div className="row" key={title} style={tone(color)}>
            <Icon name={icon} />
            <span>
              <b>{title}</b>
              {slot.lines?.length ? (
                <ul className="panel">
                  {slot.lines.map((row) => (
                    <li key={row.text}>
                      {row.href ? <a href={row.href}>{row.text}</a> : row.text}
                    </li>
                  ))}
                </ul>
              ) : slot.url ? (
                <a href={slot.url} style={{ color: "inherit" }}>
                  {slot.line}
                </a>
              ) : (
                slot.line
              )}
            </span>
          </div>
        ))}
        <h3>Афиша</h3>
        {events.length ? (
          events.map((event) => <EventRow key={event.id} event={event} />)
        ) : (
          <p className="mt">{pages.emptyEvents}</p>
        )}
        <a className="more" href="#afisha">
          Вся афиша
        </a>
        <SideAd />
      </div>
    </aside>
  );
}

function EventRow({ event }: { event: EventView }) {
  const meta = eventMeta(event);
  return (
    <div className="ev">
      <div className="dd">
        {event.day}
        {event.month ? <small>{event.month}</small> : null}
      </div>
      <div>
        <b>
          {event.href ? (
            <a
              {...outbound(event.href, event.external)}
              style={{ color: "inherit", textDecoration: "none" }}
            >
              {event.title}
            </a>
          ) : (
            event.title
          )}
        </b>
        {meta ? <div className="mt">{meta}</div> : null}
        {event.also ? <div className="mt">{event.also}</div> : null}
      </div>
    </div>
  );
}

function Slip({ item }: { item: OutageView }) {
  const body = (
    <>
      <div className="sh">
        <Icon name={item.icon} />
        <b>{item.title}</b>
        {item.when ? <span className="chip">{item.when}</span> : null}
      </div>
      {item.time ? <div className="tm">{item.time}</div> : null}
      {item.place ? <b>{item.place}</b> : null}
      {item.note ? <div className="mt">{item.note}</div> : null}
      {item.also ? <div className="mt">{item.also}</div> : null}
    </>
  );
  if (!item.href) {
    return (
      <div className="slip" style={tone(item.color)}>
        {body}
      </div>
    );
  }
  return (
    <a
      className="slip"
      {...outbound(item.href, item.external)}
      style={{ ...tone(item.color), color: "inherit", textDecoration: "none" }}
    >
      {body}
    </a>
  );
}

function Home({ pages }: { pages: PageBundle }) {
  const lead = pages.news[0];
  return (
    <div>
      <figure className="hero">
        <svg
          viewBox="0 0 1000 700"
          preserveAspectRatio="xMidYMid slice"
          role="img"
          aria-label="Московские ворота Вознесенской мануфактуры, 1878 год"
          dangerouslySetInnerHTML={{ __html: GATE_SVG }}
        />
        <figcaption className="cap">
          Московские ворота Вознесенской мануфактуры, 1878 год. Заречный тупик.
        </figcaption>
      </figure>
      {lead ? (
        <section className="main">
          <div className="rub">
            {lead.kicker}
            {lead.when ? `, ${lead.when}` : ""}
          </div>
          <h2>{lead.title}</h2>
          <p className="lead">{lead.lead}</p>
          {lead.also ? <p className="mt">{lead.also}</p> : null}
          <PhotoFrame src={lead.image} section={lead.section} tall />
          {lead.href ? (
            <a className="btn" {...outbound(lead.href, lead.external)}>
              Читать материал
            </a>
          ) : null}
          <AdminEdit href={lead.href ?? ""} />
          <AdminDelete id={lead.id} url={lead.href ?? ""} />
        </section>
      ) : (
        <section className="main">
          <h2>В лентах пока тихо</h2>
          <p className="lead">Новых сообщений по Красноармейску нет.</p>
        </section>
      )}
      <div className="g">
        <Feed items={pages.news} skip />
        <Side pages={pages} />
      </div>
    </div>
  );
}

function Zhkh({ pages }: { pages: PageBundle }) {
  const [shown, setShown] = useState(12);
  const notices = pages.notices.slice(0, shown);
  return (
    <div className="pg">
      <h1>ЖКХ</h1>
      <p className="lead">Что отключат и когда. Воду лучше запасти с вечера.</p>
      {pages.outages.length ? (
        <div className="cards">
          {pages.outages.map((item) => (
            <Slip key={item.id} item={item} />
          ))}
        </div>
      ) : (
        <p className="none">{pages.emptyOutages}</p>
      )}
      {pages.notices.length ? (
        <>
          <h2>Сообщения</h2>
          {notices.map((item) => (
            <Item key={item.id} item={item} />
          ))}
          <More count={pages.notices.length} shown={notices.length} onMore={() => setShown((value) => value + 12)} />
        </>
      ) : null}
      <h2>Заметки</h2>
      <ul className="nt">
        {NOTES.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  );
}

function SideAd() {
  const ads = useContext(BoardAds);
  return <AdMark creative={ads.side} />;
}

function BusBoard() {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="buses">
      {ROUTES.map((route) => (
        <button
          key={route.num}
          type="button"
          className={open === route.num ? "bus on" : "bus"}
          onClick={() => setOpen((value) => (value === route.num ? null : route.num))}
        >
          <span className="rt">{route.num}</span>
          <span>
            <b>{route.title}</b>
            <span className="mt">{route.note}</span>
            {open === route.num ? <span className="mt">{route.stops}</span> : null}
          </span>
        </button>
      ))}
    </div>
  );
}

function Transport({ pages }: { pages: PageBundle }) {
  const [shown, setShown] = useState(12);
  const list = pages.news.filter((item) => item.section === "transport");
  const page = list.slice(0, shown);
  if (pages.origin !== "static") {
    return (
      <div className="pg">
        <h1>Транспорт</h1>
        <BusBoard />
        <p className="lead">Сообщения о маршрутах, тарифах и перекрытиях.</p>
        {page.length ? (
          page.map((item) => <Item key={item.id} item={item} />)
        ) : (
          <p className="none">В лентах нет сообщений о транспорте.</p>
        )}
        <More count={list.length} shown={page.length} onMore={() => setShown((value) => value + 12)} />
      </div>
    );
  }
  return (
    <div className="pg">
      <h1>Транспорт</h1>
      <p className="lead">Что изменилось из-за ремонта у ворот.</p>
      <table>
        <thead>
          <tr>
            <th>Маршрут</th>
            <th>Что изменилось</th>
          </tr>
        </thead>
        <tbody>
          {ROUTES.map((route) => (
            <tr key={route.num}>
              <td>
                <span className="rt">{route.num}</span>
              </td>
              <td>
                <b>{route.title}</b>
                <br />
                {route.note}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Afisha({ pages }: { pages: PageBundle }) {
  const [shown, setShown] = useState(12);
  const page = pages.events.slice(0, shown);
  return (
    <div className="pg evs">
      <h1>Афиша</h1>
      <p className="lead">Что будет в городе на этой неделе.</p>
      {page.length ? (
        page.map((event) => <EventRow key={event.id} event={event} />)
      ) : (
        <p className="none">{pages.emptyEvents}</p>
      )}
      <More count={pages.events.length} shown={page.length} onMore={() => setShown((value) => value + 12)} />
    </div>
  );
}

type Note = { id: string; category: string; body: string; contactKind: string; contact: string; createdAt: string };

function Ads() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [section, setSection] = useState(AD_SECTIONS[0] ?? "Продам");
  const [text, setText] = useState("");
  const [kind, setKind] = useState("phone");
  const [contact, setContact] = useState("");
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState("");
  const [message, setMessage] = useState("");
  const [phones, setPhones] = useState<Record<string, string>>({});
  useEffect(() => {
    void fetch("/api/board")
      .then((response) => response.json())
      .then((data: { classifieds?: Note[] }) => setNotes(data.classifieds ?? []))
      .catch(() => setNotes([]));
  }, []);
  async function add() {
    if (!consent) {
      setMessage("Нужно согласие на обработку данных.");
      return;
    }
    const response = await fetch("/api/board", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ category: section, body: text, contactKind: kind, contact, consent, website }),
    });
    if (!response.ok) {
      setMessage(response.status === 429 ? "Слишком часто. Подождите минуту." : "Не отправилось.");
      return;
    }
    setText("");
    setContact("");
    setMessage("Объявление принято. Оно пропадёт через 30 дней.");
    const data = (await fetch("/api/board").then((item) => item.json())) as { classifieds?: Note[] };
    setNotes(data.classifieds ?? []);
  }
  async function showPhone(id: string) {
    const data = (await fetch("/api/board", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "phone", id }),
    }).then((item) => item.json())) as { phone?: string };
    if (data.phone) setPhones((prev) => ({ ...prev, [id]: data.phone as string }));
  }
  return (
    <div className="pg">
      <h1>Объявления</h1>
      <p className="lead">Частные объявления. Через 30 дней снимаются сами.</p>
      <div className="fm">
        <label htmlFor="s">Раздел</label>
        <select id="s" value={section} onChange={(e) => setSection(e.target.value)}>
          {AD_SECTIONS.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
        <label htmlFor="x">Текст</label>
        <textarea id="x" value={text} onChange={(e) => setText(e.target.value)} />
        <label htmlFor="k">Как связаться</label>
        <select id="k" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="phone">Телефон</option>
          <option value="email">Почта</option>
          <option value="social">Ссылка VK или Telegram</option>
        </select>
        <input value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Контакт" />
        <input className="hp" value={website} onChange={(e) => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" />
        <label>
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> Согласен на обработку данных по{" "}
          <a href="/privacy">политике</a>
        </label>
        <button className="btn" type="button" onClick={() => void add()}>
          Подать объявление
        </button>
        {message ? <p className="mt">{message}</p> : null}
      </div>
      {notes.map((note) => (
        <div className="ad" key={note.id}>
          <span className="chip">{note.category}</span>
          <p>{note.body}</p>
          {note.contactKind === "phone" ? (
            phones[note.id] ? (
              <b>{phones[note.id]}</b>
            ) : (
              <button className="x" type="button" onClick={() => void showPhone(note.id)}>
                Показать телефон
              </button>
            )
          ) : (
            <b>{note.contact}</b>
          )}
        </div>
      ))}
      <p className="mt">
        <a href="/terms">Условия объявлений</a>
      </p>
    </div>
  );
}

function Info() {
  return (
    <div className="pg">
      <h1>Справочник</h1>
      <p className="lead">Куда идти и кому звонить. Всё на одном экране.</p>
      <div className="cards">
        {PLACES.map(([title, address, hours, color, icon]) => (
          <div className="slip" key={title} style={tone(color)}>
            <div className="sh">
              <Icon name={icon} />
              <b>{title}</b>
            </div>
            <div className="tm sm">{address}</div>
            <div className="mt">{hours}</div>
          </div>
        ))}
      </div>
      <div className="sos">
        <div className="num">112</div>
        <div>Единый номер экстренных служб. Звонок бесплатный, с любого телефона.</div>
      </div>
      <div className="nums">
        {(
          [
            ["101", "Пожарные"],
            ["102", "Полиция"],
            ["103", "Скорая"],
            ["104", "Газовая служба"],
          ] as const
        ).map(([num, title]) => (
          <a key={num} href={`tel:${num}`}>
            <b>{num}</b>
            {title}
          </a>
        ))}
      </div>
      <p className="mt">Справочно. Часы работы и телефоны меняются — перед визитом перезвоните.</p>
    </div>
  );
}

function isSection(value: string): value is Section {
  return (SECTIONS as readonly string[]).includes(value);
}

export function IssueFrame({
  pages,
  archive = false,
  archiveCurrent = false,
  query = "",
  current,
  homeHash = true,
  admin = false,
  children,
}: {
  pages: PageBundle;
  archive?: boolean;
  archiveCurrent?: boolean;
  query?: string;
  current?: Section;
  homeHash?: boolean;
  admin?: boolean;
  children: React.ReactNode;
}) {
  const [big, setBig] = useState(false);
  const [bigReady, setBigReady] = useState(false);
  const [creatives, setCreatives] = useState<Partial<Record<"header" | "feed" | "side", Creative>>>({});
  useEffect(() => {
    void fetch("/api/board")
      .then((response) => response.json())
      .then((data: { ads?: Partial<Record<"header" | "feed" | "side", Creative>> }) => setCreatives(data.ads ?? {}))
      .catch(() => setCreatives({}));
  }, []);
  useEffect(() => {
    try {
      setBig(localStorage.getItem("ks-big") === "1");
    } catch {
      setBig(false);
    }
    setBigReady(true);
  }, []);
  useEffect(() => {
    if (!bigReady) return;
    document.documentElement.classList.toggle("big", big);
    try {
      localStorage.setItem("ks-big", big ? "1" : "0");
    } catch {
      /* крупный шрифт всё равно включён, пока открыта вкладка */
    }
  }, [big, bigReady]);
  const fontButton = (
    <button
      className="aa"
      type="button"
      aria-pressed={big}
      onClick={() => setBig((value) => !value)}
    >
      {big ? "Обычный шрифт" : "Крупный шрифт"}
    </button>
  );
  return (
    <BoardAds.Provider value={creatives}>
    <AdminOn.Provider value={admin}>
    <div>
      <div className="w">
        <div className="q">{pages.banner}</div>
        <a className="mast" href={homeHash ? "#home" : "/#home"}>
          <svg viewBox="96 62 808 540" aria-hidden="true">
            <path fillRule="evenodd" d={MARK_PATH} />
          </svg>
          <div>
            <div className="ti">Красноармейск Сегодня</div>
            <div className="sub">Пушкинский округ, Подмосковье</div>
          </div>
        </a>
        <div className="dr">
          <span>
            <TearOff label={pages.issueLabel} />
          </span>
          {archive ? (
            <div className="dr-tools">
              <form className="find" action="/search" method="get" role="search">
                <label className="find-lb" htmlFor="site-q">
                  Поиск
                </label>
                <input
                  id="site-q"
                  className="find-in"
                  type="search"
                  name="q"
                  defaultValue={query}
                  placeholder="вода, Чкалова"
                />
              </form>
              {fontButton}
            </div>
          ) : (
            fontButton
          )}
        </div>
        <nav aria-label="Разделы">
          {NAV.map(([key, title, icon]) => (
            <a
              key={key}
              href={homeHash ? `#${key}` : `/#${key}`}
              className={current === key ? "on" : undefined}
              aria-current={current === key ? "page" : undefined}
            >
              <Icon name={icon} />
              {title}
            </a>
          ))}
        </nav>
        <AdMark creative={creatives.header} />
        {children}
      </div>
      <footer className="w ft">
        Красноармейск Сегодня. {pages.banner}{" "}
        <a href="/privacy">Политика</a> <a href="/terms">Условия</a>{" "}
        <a href="/admin" style={{ color: "inherit", opacity: 0.4, textDecoration: "none" }}>
          ©
        </a>
        {admin ? (
          <>
            {" "}
            <a href="/admin">Написать публикацию</a> <a href="/admin/settings">Настройки</a>
          </>
        ) : null}
      </footer>
    </div>
    </AdminOn.Provider>
    </BoardAds.Provider>
  );
}

export function Paper({
  pages,
  initial = "home",
  archive = false,
  admin = false,
}: {
  pages: PageBundle;
  initial?: Section;
  archive?: boolean;
  admin?: boolean;
}) {
  const [section, setSection] = useState<Section>(initial);
  useEffect(() => {
    const read = () => {
      const hash = location.hash.replace(/^#/, "");
      setSection(isSection(hash) ? hash : initial);
      scrollTo(0, 0);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [initial]);
  return (
    <IssueFrame pages={pages} archive={archive} current={section} admin={admin}>
      {section === "home" ? <Home pages={pages} /> : null}
      {section === "news" ? (
        <div className="pg">
          <h1>Новости</h1>
          <Feed items={pages.news} />
        </div>
      ) : null}
      {section === "zhkh" ? <Zhkh pages={pages} /> : null}
      {section === "transport" ? <Transport pages={pages} /> : null}
      {section === "afisha" ? <Afisha pages={pages} /> : null}
      {section === "ads" ? <Ads /> : null}
      {section === "info" ? <Info /> : null}
    </IssueFrame>
  );
}
