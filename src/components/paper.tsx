import { createContext, useContext, useEffect, useState, type CSSProperties } from "react";
import type { EventView, NewsView, OutageView, PageBundle } from "@/lib/digest-view";
import { eventMeta } from "@/lib/digest-view";
import { GATES_LOGO_DATA_URI, iconPath, type PaperIcon } from "@/components/paper-mark";
import { intervalLine, type BusRoute } from "@/lib/bus";
import { publicSlotView } from "@/lib/ad-slots-view";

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

const PLACES: [string, string, string, string, PaperIcon][] = [
  ["Администрация", "ул. Чкалова, 25", "Часы ориентировочно: пн–пт, 9:00–18:00", "#1E3A52", "home"],
  ["МФЦ", "пр-т Испытателей, 7", "Часы ориентировочно: пн–сб, 9:00–20:00", "#B8432F", "note"],
];

const AD_SECTIONS = ["Находки и потери", "Отдам даром", "Соседи и помощь", "Личные вещи"];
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
      {show && !tall ? <span className="blur" style={{ backgroundImage: `url(${src})` }} /> : null}
      {show ? (
        <img src={src ?? ""} alt="" onError={() => setBroken(true)} />
      ) : section === "transport" ? (
        <span className="tile bus-fallback" style={{ background: "#1E3A52" }}>
          <svg className="i" viewBox="0 0 24 24" fillRule="evenodd" aria-hidden="true">
            <path d={iconPath("bus")} />
          </svg>
        </span>
      ) : (
        <span className="cover">{cover?.[1]}</span>
      )}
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
type Creative = { id: string; imageUrl: string; link: string; headline?: string; mark?: string };
const BoardAds = createContext<Partial<Record<"header" | "feed" | "side", Creative>>>({});

function AdMark({
  creative,
  slot,
}: {
  creative: Creative | undefined;
  slot: "header" | "feed" | "side";
}) {
  const shown = publicSlotView(creative);
  if (!shown) return null;
  const mark = shown.mark?.trim() || "Реклама";
  const headline = shown.headline?.trim() || "";
  const plain = slot === "header" && !headline;
  const body = (
    <span className={`promo promo-${slot}${plain ? " promo-plain" : ""}`}>
      <span className="promo-media">
        <img src={shown.imageUrl} alt={headline} loading="lazy" />
        {slot === "feed" || plain ? <small className="promo-mark">{mark}</small> : null}
      </span>
      {slot === "header" && headline ? (
        <span className="promo-copy">
          <b className="promo-title">{headline}</b>
          <small className="promo-mark">{mark}</small>
          {shown.link ? <span className="promo-go">Перейти →</span> : null}
        </span>
      ) : null}
      {slot !== "header" && (headline || slot === "side") ? (
        <span className="promo-foot">
          {headline ? <b className="promo-title">{headline}</b> : <span />}
          {slot === "side" ? <small className="promo-mark">{mark}</small> : null}
        </span>
      ) : null}
    </span>
  );
  return shown.link ? (
    <a className="promo-link" href={shown.link} target="_blank" rel="noreferrer">
      {body}
    </a>
  ) : (
    body
  );
}

const MONTH_NOM: Record<string, string> = {
  января: "Январь",
  февраля: "Февраль",
  марта: "Март",
  апреля: "Апрель",
  мая: "Май",
  июня: "Июнь",
  июля: "Июль",
  августа: "Август",
  сентября: "Сентябрь",
  октября: "Октябрь",
  ноября: "Ноябрь",
  декабря: "Декабрь",
};

function TearOff({ label }: { label: string }) {
  const match = label.match(/(\p{L}+),\s+(\d+)\s+(\p{L}+)/u);
  const weekday = match?.[1] ?? "";
  const day = match?.[2] ?? "";
  const rawMonth = match?.[3] ?? "";
  const month = MONTH_NOM[rawMonth.toLowerCase()] ?? rawMonth;
  return (
    <span className="tear tear-cal" aria-label={label}>
      <span className="tear-m">{month}</span>
      <b>{day}</b>
      <small>{weekday}</small>
    </span>
  );
}

type WeatherKind = "clear" | "partly" | "cloudy" | "fog" | "rain" | "snow" | "storm";

type WeatherBadgeData = {
  ok?: boolean;
  temp?: string;
  label?: string;
  kind?: WeatherKind;
  tip?: string;
  min?: string | null;
  max?: string | null;
};

function WeatherIcon({ kind }: { kind: WeatherKind }) {
  const cloud = (
    <path
      d="M11 26h17a6 6 0 0 0 .8-11.9A8.5 8.5 0 0 0 12.6 12 6.5 6.5 0 0 0 11 26Z"
      fill="#7C8EA3"
      stroke="#1A2330"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
  );
  const softCloud = (
    <path
      d="M10 25h17a5.5 5.5 0 0 0 .7-11A8 8 0 0 0 12.4 12a6 6 0 0 0-2.4 13Z"
      fill="#DCE4EE"
      stroke="#1A2330"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
  );
  return (
    <svg className="w-ico" viewBox="0 0 36 36" aria-hidden="true">
      {kind === "clear" ? (
        <g>
          <circle cx="18" cy="18" r="7.5" fill="#F2B830" stroke="#1A2330" strokeWidth="1.6" />
          <g stroke="#D99B16" strokeWidth="2" strokeLinecap="round">
            <line x1="18" y1="4" x2="18" y2="7.5" />
            <line x1="18" y1="28.5" x2="18" y2="32" />
            <line x1="4" y1="18" x2="7.5" y2="18" />
            <line x1="28.5" y1="18" x2="32" y2="18" />
            <line x1="8.1" y1="8.1" x2="10.6" y2="10.6" />
            <line x1="25.4" y1="25.4" x2="27.9" y2="27.9" />
            <line x1="27.9" y1="8.1" x2="25.4" y2="10.6" />
            <line x1="10.6" y1="25.4" x2="8.1" y2="27.9" />
          </g>
        </g>
      ) : kind === "partly" ? (
        <g>
          <circle cx="24" cy="12" r="5.5" fill="#F2B830" stroke="#1A2330" strokeWidth="1.5" />
          <g stroke="#D99B16" strokeWidth="1.7" strokeLinecap="round">
            <line x1="24" y1="3.5" x2="24" y2="5.2" />
            <line x1="32.5" y1="12" x2="30.8" y2="12" />
            <line x1="30" y1="6" x2="28.8" y2="7.2" />
            <line x1="18" y1="6" x2="19.2" y2="7.2" />
          </g>
          {softCloud}
        </g>
      ) : kind === "cloudy" ? (
        cloud
      ) : kind === "snow" ? (
        <g>
          {softCloud}
          <g fill="#2B6CB0">
            <circle cx="13" cy="29.5" r="1.7" />
            <circle cx="19" cy="31.5" r="1.7" />
            <circle cx="25" cy="29.5" r="1.7" />
          </g>
        </g>
      ) : kind === "rain" ? (
        <g>
          {cloud}
          <g stroke="#2563EB" strokeWidth="2" strokeLinecap="round">
            <line x1="13" y1="29" x2="11.5" y2="33" />
            <line x1="19" y1="29" x2="17.5" y2="33" />
            <line x1="25" y1="29" x2="23.5" y2="33" />
          </g>
        </g>
      ) : kind === "storm" ? (
        <g>
          {cloud}
          <polygon points="19,25 14.5,31 18.5,31 16.5,35.5 23,29 19,29" fill="#F2B830" stroke="#1A2330" strokeWidth="1" strokeLinejoin="round" />
        </g>
      ) : (
        <g>
          {softCloud}
          <g stroke="#64748B" strokeWidth="2" strokeLinecap="round">
            <line x1="9" y1="29.5" x2="27" y2="29.5" />
            <line x1="12" y1="33" x2="24" y2="33" />
          </g>
        </g>
      )}
    </svg>
  );
}

function WeatherBadge() {
  const [weather, setWeather] = useState<WeatherBadgeData | null>(null);
  useEffect(() => {
    let alive = true;
    void fetch("/api/weather")
      .then((response) => (response.ok ? response.json() : null))
      .then((data: WeatherBadgeData | null) => {
        if (alive && data?.ok && data.temp) setWeather(data);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  if (!weather?.ok || !weather.temp) return null;
  const range = weather.min && weather.max ? `${weather.min}…${weather.max}` : "";
  const tipPart = weather.tip ? `. ${weather.tip}` : "";
  const title = `Погода сегодня: ${weather.temp}, ${weather.label ?? ""}${range ? ` (${range})` : ""}${tipPart}`;
  return (
    <span className="tear tear-w" title={title} aria-label={title}>
      <WeatherIcon kind={weather.kind ?? "cloudy"} />
      <span className="w-meta">
        <b>{weather.temp}</b>
        <small>{weather.label}</small>
        {range ? <span className="w-rng">{range}</span> : null}
      </span>
      {weather.tip ? (
        <span className="w-tip">
          <span className="w-tip-h">Что надеть</span>
          <span className="w-tip-t">{weather.tip}</span>
        </span>
      ) : null}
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
  return <AdMark slot="feed" creative={ads.feed} />;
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
            {index === 1 || (index > 1 && (index - 1) % 6 === 0) ? <FeedAd /> : null}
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
      <div className={event.month ? "dd" : "dd ask"}>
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
  return <AdMark slot="side" creative={ads.side} />;
}

function RouteTiles() {
  const [routes, setRoutes] = useState<BusRoute[]>([]);
  useEffect(() => {
    void fetch("/api/board")
      .then((response) => response.json())
      .then((data: { routes?: BusRoute[] }) => setRoutes(data.routes ?? []))
      .catch(() => setRoutes([]));
  }, []);
  if (!routes.length) return <p className="none">Расписание ещё не заполнено.</p>;
  return (
    <div className="buses">
      {routes.map((route) => {
        const from = route.forward[0]?.name;
        const to = route.forward[route.forward.length - 1]?.name;
        const span = from && to && from !== to ? `${from} → ${to}` : route.name;
        return (
          <a key={route.id} className="bus" href={`/transport/${encodeURIComponent(route.id)}`}>
            <span className="rt">{route.number}</span>
            <span className="bus-copy">
              <b>{span}</b>
              <span className="mt">{intervalLine(route)}</span>
            </span>
            <span className="bus-go" aria-hidden="true">
              →
            </span>
          </a>
        );
      })}
    </div>
  );
}

export function Transport({ pages }: { pages: PageBundle }) {
  const [shown, setShown] = useState(12);
  const list = pages.news.filter((item) => item.section === "transport");
  const page = list.slice(0, shown);
  return (
    <div className="pg">
      <div className="rub">Городской транспорт</div>
      <h1>Транспорт</h1>
      <RouteTiles />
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

const AD_TONES: Record<string, string> = {
  "Находки и потери": "lost",
  "Отдам даром": "free",
  "Соседи и помощь": "help",
  "Личные вещи": "things",
};

const BOARD_MONTHS = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];

function moscowDay(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Moscow", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function boardDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const day = moscowDay(date);
  if (day === moscowDay(now)) return "Сегодня";
  if (day === moscowDay(new Date(now.getTime() - 86400000))) return "Вчера";
  const parts = new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", day: "numeric", month: "numeric" }).formatToParts(date);
  const d = parts.find((part) => part.type === "day")?.value ?? "";
  const m = Number(parts.find((part) => part.type === "month")?.value ?? "0");
  return d && m ? `${d} ${BOARD_MONTHS[m - 1]}` : "";
}

function contactHref(kind: string, contact: string): string | null {
  const value = contact.trim();
  if (kind === "email" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return `mailto:${value}`;
  if (kind === "social") {
    if (/^https?:\/\//i.test(value)) return value;
    if (/^(t\.me|vk\.com)\//i.test(value)) return `https://${value}`;
    if (/^@[A-Za-z0-9_]{3,}$/.test(value)) return `https://t.me/${value.slice(1)}`;
  }
  return null;
}

function socialLabel(contact: string): string {
  const value = contact.toLowerCase();
  if (value.includes("vk.com") || value.includes("vkontakte")) return "Написать во ВКонтакте";
  if (value.includes("t.me") || value.includes("telegram") || value.trim().startsWith("@")) return "Написать в Telegram";
  return "Открыть контакт";
}

function Ads() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [filter, setFilter] = useState("Все");
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState(AD_SECTIONS[0] ?? "Находки и потери");
  const [text, setText] = useState("");
  const [kind, setKind] = useState("phone");
  const [contact, setContact] = useState("");
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [phones, setPhones] = useState<Record<string, string>>({});
  useEffect(() => {
    void fetch("/api/board")
      .then((response) => response.json())
      .then((data: { classifieds?: Note[] }) => setNotes(data.classifieds ?? []))
      .catch(() => setNotes([]))
      .finally(() => setLoaded(true));
  }, []);
  function openForm(category?: string) {
    if (category && AD_SECTIONS.includes(category)) setSection(category);
    setOpen(true);
    setTimeout(() => document.getElementById("board-form")?.scrollIntoView({ behavior: "smooth", block: "start" }), 30);
  }
  async function add() {
    if (!consent) {
      setMessage("Нужно согласие на обработку данных.");
      return;
    }
    if (text.trim().length < 8 || contact.trim().length < 4) {
      setMessage("Напишите текст объявления (хотя бы несколько слов) и контакт для связи.");
      return;
    }
    setSending(true);
    try {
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
    } catch {
      setMessage("Не отправилось.");
    } finally {
      setSending(false);
    }
  }
  async function showPhone(id: string) {
    const data = (await fetch("/api/board", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "phone", id }),
    }).then((item) => item.json())) as { phone?: string };
    if (data.phone) setPhones((prev) => ({ ...prev, [id]: data.phone as string }));
  }
  const visible = filter === "Все" ? notes : notes.filter((note) => note.category === filter);
  return (
    <div className="pg board">
      <div className="board-head">
        <div>
          <h1>Соседская доска</h1>
          <p className="lead">Бесплатные частные объявления жителей. Без спама и перекупов, снимаются через 30 дней.</p>
        </div>
        <button
          className="btn board-add"
          type="button"
          aria-expanded={open}
          aria-controls="board-form"
          onClick={() => (open ? setOpen(false) : openForm(filter))}
        >
          {open ? "Свернуть форму" : "+ Подать объявление"}
        </button>
      </div>
      <div className="board-filters" role="group" aria-label="Рубрики объявлений">
        {["Все", ...AD_SECTIONS].map((option) => (
          <button
            key={option}
            type="button"
            className={filter === option ? "pill on" : "pill"}
            aria-pressed={filter === option}
            onClick={() => setFilter(option)}
          >
            {option}
          </button>
        ))}
      </div>
      {open ? (
        <div className="fm board-form" id="board-form">
          <h2>Подать частное объявление</h2>
          <label htmlFor="s">Рубрика</label>
          <select id="s" value={section} onChange={(e) => setSection(e.target.value)}>
            {AD_SECTIONS.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
          <label htmlFor="x">Текст объявления</label>
          <textarea
            id="x"
            value={text}
            maxLength={350}
            onChange={(e) => setText(e.target.value)}
            placeholder="Коротко: что случилось, что отдаёте или что ищете, и где"
          />
          <p className="hint">
            До 350 знаков. Только частные некоммерческие объявления. Коммерческие объявления, услуги и реклама размещаются через редакцию.
          </p>
          <label htmlFor="k">Как связаться</label>
          <select id="k" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="phone">Телефон</option>
            <option value="email">Почта</option>
            <option value="social">Ссылка VK или Telegram</option>
          </select>
          <input
            value={contact}
            onChange={(e) => setContact(e.target.value)}
            maxLength={120}
            placeholder={kind === "phone" ? "Телефон" : kind === "email" ? "Почта" : "Ссылка VK или Telegram"}
            aria-label="Контакт"
          />
          {kind === "phone" ? <p className="hint">Телефон скрыт за кнопкой «Показать телефон», чтобы его не собирали спам-боты.</p> : null}
          <input className="hp" name="website" value={website} onChange={(e) => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" />
          <label>
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> Согласен на обработку данных по{" "}
            <a href="/privacy">политике</a>
          </label>
          <div className="board-form-actions">
            <button className="btn" type="button" disabled={sending} onClick={() => void add()}>
              Опубликовать
            </button>
            <button className="btn ghost" type="button" onClick={() => setOpen(false)}>
              Отмена
            </button>
          </div>
          {message ? <p className="mt" role="status">{message}</p> : null}
        </div>
      ) : message ? (
        <p className="mt" role="status">{message}</p>
      ) : null}
      <div className="board-layout">
        <div className="board-main">
          {visible.length ? (
            <div className="board-grid">
              {visible.map((note) => {
                const href = contactHref(note.contactKind, note.contact);
                const when = boardDate(note.createdAt);
                return (
                  <article className="board-card" key={note.id}>
                    <div className="board-card-top">
                      <span className={`board-badge ${AD_TONES[note.category] ?? "legacy"}`}>{note.category}</span>
                      {when ? (
                        <time className="board-date" dateTime={note.createdAt}>
                          {when}
                        </time>
                      ) : null}
                    </div>
                    <p>{note.body}</p>
                    {note.contactKind === "phone" ? (
                      phones[note.id] ? (
                        <a className="board-contact" href={`tel:${phones[note.id]?.replace(/[^\d+]/g, "")}`}>
                          {phones[note.id]}
                        </a>
                      ) : (
                        <button className="board-contact" type="button" onClick={() => void showPhone(note.id)}>
                          Показать телефон
                        </button>
                      )
                    ) : href ? (
                      <a className="board-contact" href={href} target={note.contactKind === "social" ? "_blank" : undefined} rel="noreferrer">
                        {note.contactKind === "email" ? "Написать на почту" : socialLabel(note.contact)}
                      </a>
                    ) : (
                      <b className="board-contact plain">{note.contact}</b>
                    )}
                  </article>
                );
              })}
            </div>
          ) : loaded ? (
            <div className="board-empty">
              <p>
                {filter === "Все"
                  ? "На доске пока пусто. Оставьте первое объявление — соседи его увидят."
                  : `В рубрике «${filter}» пока нет объявлений. Можно оставить первое.`}
              </p>
              <button className="btn" type="button" onClick={() => openForm(filter)}>
                + Подать объявление
              </button>
            </div>
          ) : (
            <p className="none">Загружаем объявления…</p>
          )}
        </div>
        <aside className="board-biz" aria-labelledby="board-biz-title">
          <div className="board-biz-kicker">Реклама и услуги</div>
          <h2 id="board-biz-title">Для бизнеса и мастеров</h2>
          <p>Услуги, аренда, вакансии и реклама — размещаем платно, по договорённости с редакцией.</p>
          <a className="btn board-biz-btn" href="/about#contact">
            Написать редакции
          </a>
        </aside>
      </div>
      <p className="mt board-terms">
        <a href="/terms">Условия размещения объявлений →</a>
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
          <img className="mast-logo" src={GATES_LOGO_DATA_URI} alt="" />
          <div>
            <div className="ti">Красноармейск Рядом</div>
            <div className="sub">Пушкинский округ, Подмосковье</div>
          </div>
        </a>
        <div className="dr">
          <span className="dr-badges">
            <TearOff label={pages.issueLabel} />
            <WeatherBadge />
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
        <AdMark slot="header" creative={creatives.header} />
        {children}
      </div>
      <footer className="w ft">
        <div className="ft-grid">
          <div className="ft-brand">
            <div className="ft-name">Красноармейск Рядом</div>
            <p className="ft-desc">
              Городской выпуск Красноармейска: новости, ЖКХ, транспорт, афиша и соседская доска.
            </p>
            <div className="ft-support">
              <span>Сделано при поддержке</span>
              <a
                className="ft-kuma"
                href="https://kumazor.ru/"
                target="_blank"
                rel="noreferrer"
                aria-label="Kumazor"
              >
                <img src="https://kumazor.ru/kuma-logo.png?v=3" alt="Kumazor" width={44} height={44} />
                <span className="ft-kuma-word">Kumazor</span>
              </a>
            </div>
          </div>
          <div className="ft-col">
            <div className="ft-h">Разделы</div>
            <div className="ft-links">
              <a href="/#news">Новости</a>
              <a href="/#zhkh">ЖКХ</a>
              <a href="/#transport">Транспорт</a>
              <a href="/#afisha">Афиша</a>
              <a href="/#ads">Объявления</a>
              <a href="/#info">Справочник</a>
            </div>
          </div>
          <div className="ft-col">
            <div className="ft-h">Ресурс</div>
            <div className="ft-links">
              <a href="/about">О ресурсе</a>
              <a href="/about#contact">Связаться и реклама</a>
              <a href="/terms">Правила сайта</a>
              <a href="/privacy">Конфиденциальность</a>
            </div>
          </div>
        </div>
        <div className="ft-bottom">
          <div className="ft-copy">
            <a href="/admin" className="ft-c" aria-label="Вход в редакцию">
              ©
            </a>{" "}
            2026 Красноармейск Рядом. Все права защищены.
          </div>
          <div className="ft-dev">
            <span>Разработчик: Смирнов Н.М.</span>
            <span className="ft-sep">·</span>
            <span>Информационный ресурс · не является СМИ · 16+</span>
            {admin ? (
              <>
                <span className="ft-sep">·</span>
                <a href="/admin">Написать публикацию</a>
                <span className="ft-sep">·</span>
                <a href="/admin/settings">Настройки</a>
              </>
            ) : null}
          </div>
        </div>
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
