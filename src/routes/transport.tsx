import { createFileRoute, Link, Outlet, useRouterState } from "@tanstack/react-router";
import { articlesBy, formatDate } from "@/lib/content";
import { Kicker } from "@/components/site-shell";

export const Route = createFileRoute("/transport")({ component: TransportPage });

const ROWS = [
  { route: "Автобус до станции", note: "Расписание подставим из официального источника, не из чата." },
  { route: "Дороги", note: "Перекрытие публикуется только со сроком и объездом." },
  { route: "Освещение", note: "Негорящий участок — отдельная короткая заметка, не комментарий." },
];

function TransportPage() {
  const path = useRouterState({ select: (state) => state.location.pathname }).replace(/\/$/, "");
  if (path !== "/transport") return <Outlet />;
  const items = articlesBy("transport");
  return (
    <div>
      <Kicker>Транспорт и дороги</Kicker>
      <h1 className="mt-2 font-serif text-4xl text-navy">Как проехать</h1>
      <p className="mt-3 max-w-2xl text-muted">
        Маршруты, ремонты, ямы и свет. Пока раздел показывает формат, а не живую сводку.
      </p>
      <ul className="mt-8 divide-y divide-line border-y border-line">
        {ROWS.map((row) => (
          <li key={row.route} className="grid gap-1 py-4 sm:grid-cols-[180px_1fr]">
            <span className="font-semibold text-navy">{row.route}</span>
            <span className="text-muted">{row.note}</span>
          </li>
        ))}
      </ul>
      <ul className="mt-8">
        {items.map((a) => (
          <li key={a.slug}>
            <h2 className="font-serif text-2xl">
              <Link to="/news/$slug" params={{ slug: a.slug }} className="hover:text-brick">
                {a.title}
              </Link>
            </h2>
            <p className="mt-2 text-muted">{a.lead}</p>
            <p className="mt-1 text-sm text-muted tabular-nums">{formatDate(a.date)}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
