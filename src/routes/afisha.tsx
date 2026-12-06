import { createFileRoute, Link } from "@tanstack/react-router";
import { EVENTS, articlesBy, formatDate } from "@/lib/content";
import { Kicker } from "@/components/site-shell";

export const Route = createFileRoute("/afisha")({ component: AfishaPage });

function AfishaPage() {
  const items = articlesBy("afisha");
  return (
    <div>
      <Kicker>Афиша</Kicker>
      <h1 className="mt-2 font-serif text-4xl text-navy">Что будет в городе</h1>
      <p className="mt-3 max-w-2xl text-muted">
        Дата, место, кто проводит. Без этого карточка не выходит.
      </p>
      <ul className="mt-8 grid gap-4 sm:grid-cols-2">
        {EVENTS.map((event) => (
          <li key={event.title} className="border border-line p-5">
            <p className="font-serif text-3xl text-brick">{event.date}</p>
            <h2 className="mt-2 font-serif text-2xl">{event.title}</h2>
            <p className="mt-2 text-muted">{event.place}</p>
          </li>
        ))}
      </ul>
      <ul className="mt-10">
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
