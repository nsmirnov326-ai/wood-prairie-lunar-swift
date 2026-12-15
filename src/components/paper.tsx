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

const ROUTES: [string, string, string][] = [
  [
    "21",
    "Центр — Заречье",
    "Остановка «Московские ворота» на время ремонта — у проспекта, на сто метров ближе к центру",
  ],
  ["35", "Вокзал — Испытателей", "Идёт в объезд по Чкалова, рейс дольше на 4–6 минут"],
  ["7", "Кольцевой", "Без изменений"],
  ["12", "Маршрутка", "Последний рейс теперь в 22:10, было 22:30"],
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

function Tile({ color, icon, image }: { color: string; icon: PaperIcon; image: string | null }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className="tile" style={{ ...tone(color), overflow: "hidden" }}>
      {image && !broken ? (
        <img
          src={image}
          alt=""
          onError={() => setBroken(true)}
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      ) : (
        <Icon name={icon} />
      )}
    </span>
  );
}

function LeadPhoto({ src }: { src: string | null }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return null;
  return (
    <img
      src={src}
      alt=""
      onError={() => setBroken(true)}
      style={{
        display: "block",
        width: "100%",
        maxHeight: 420,
        objectFit: "cover",
        border: "2px solid var(--i)",
        margin: "0 0 16px",
      }}
    />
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
      <Tile color={item.color} icon={item.icon} image={item.image} />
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
        page.map((item) => <Item key={item.id} item={item} />)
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
  const rows: [PaperIcon, string, string, string, string | undefined][] = [
    [
      "drop",
      "Вода",
      pages.slots.water.line,
      pages.slots.water.state === "yes" ? "#1E3A52" : "#4A5461",
      pages.slots.water.url,
    ],
    [
      "bolt",
      "Свет",
      pages.slots.power.line,
      pages.slots.power.state === "yes" ? "#9A6B1E" : "#4A5461",
      pages.slots.power.url,
    ],
    [
      "road",
      "Дорога",
      pages.slots.road.line,
      pages.slots.road.state === "yes" ? "#B8432F" : "#4A5461",
      pages.slots.road.url,
    ],
  ];
  const events = pages.events.slice(0, 2);
  return (
    <aside className="side">
      <div className="box">
        <h3>Сейчас в городе</h3>
        {rows.map(([icon, title, line, color, url]) => (
          <div className="row" key={title} style={tone(color)}>
            <Icon name={icon} />
            <span>
              <b>{title}</b>
              {url ? (
                <a
                  href={url}
                  target={url.startsWith("/") ? undefined : "_blank"}
                  rel={url.startsWith("/") ? undefined : "noreferrer"}
                  style={{ color: "inherit" }}
                >
                  {line}
                </a>
              ) : (
                line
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
          <LeadPhoto src={lead.image} />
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

function Transport({ pages }: { pages: PageBundle }) {
  const [shown, setShown] = useState(12);
  const list = pages.news.filter((item) => item.section === "transport");
  const page = list.slice(0, shown);
  if (pages.origin !== "static") {
    return (
      <div className="pg">
        <h1>Транспорт</h1>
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
          {ROUTES.map(([num, title, note]) => (
            <tr key={num}>
              <td>
                <span className="rt">{num}</span>
              </td>
              <td>
                <b>{title}</b>
                <br />
                {note}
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

function Ads() {
  const [ads, setAds] = useState<Ad[]>([]);
  const [ready, setReady] = useState(false);
  const [section, setSection] = useState(AD_SECTIONS[0]);
  const [text, setText] = useState("");
  const [contact, setContact] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("ks-ads") || "[]") as Ad[];
      if (Array.isArray(saved)) setAds(saved);
    } catch {
      setAds([]);
    }
    setReady(true);
  }, []);
  function save(next: Ad[]) {
    setAds(next);
    try {
      localStorage.setItem("ks-ads", JSON.stringify(next));
    } catch {
      /* объявление остаётся на экране, даже если браузер не пустил запись */
    }
  }
  function add() {
    if (!text.trim() || !contact.trim()) {
      setMessage("Напишите текст и как с вами связаться.");
      return;
    }
    save([{ s: section, x: text.trim(), c: contact.trim(), d: Date.now() }, ...ads]);
    setText("");
    setContact("");
    setMessage("Готово: ваше объявление первое в списке.");
  }
  const shown = ready ? [...ads, ...AD_SEED] : AD_SEED;
  return (
    <div className="pg">
      <h1>Объявления</h1>
      <p className="lead">Подайте объявление за минуту. Видно только в этом браузере.</p>
      <div className="fm">
        <div>
          <label htmlFor="s">Раздел</label>
          <select id="s" value={section} onChange={(e) => setSection(e.target.value)}>
            {AD_SECTIONS.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="x">Текст</label>
          <textarea
            id="x"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Что хотите сообщить?"
          />
        </div>
        <div>
          <label htmlFor="c">Контакт</label>
          <input
            id="c"
            value={contact}
            onChange={(e) => setContact(e.target.value)}
            placeholder="Телефон или имя"
          />
        </div>
        <div>
          <button className="btn" type="button" onClick={add}>
            Подать объявление
          </button>
        </div>
        <div className="mt" aria-live="polite">
          {message}
        </div>
      </div>
      {shown.map((ad, index) => (
        <div className="ad" key={`${ad.s}-${index}`}>
          <span className="chip">{ad.s}</span>
          <span className="mt">
            {ad.d
              ? new Date(ad.d).toLocaleDateString("ru-RU", { day: "numeric", month: "long" })
              : "пример"}
          </span>
          <p>{ad.x}</p>
          <b>{ad.c}</b>
          {index < ads.length ? (
            <button
              className="x"
              type="button"
              onClick={() => save(ads.filter((_, j) => j !== index))}
            >
              Удалить
            </button>
          ) : null}
        </div>
      ))}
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
            <div className="sub">городской выпуск · Московская область</div>
          </div>
        </a>
        <div className="dr">
          <span>
            {pages.issueLabel}, выпуск № {pages.issueNo}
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
        {children}
      </div>
      <footer className="w ft">
        Красноармейск Сегодня. {pages.banner}{" "}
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
