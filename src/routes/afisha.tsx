import { pageHead, SEO_PAGES } from "@/lib/seo";
import { createFileRoute } from "@tanstack/react-router";
import { Kicker } from "@/components/site-shell";
import { loadCityPages } from "@/lib/city-pages";
import type { EventView } from "@/lib/digest-view";

export const Route = createFileRoute("/afisha")({
  head: () => pageHead(SEO_PAGES.afisha),
  loader: () => loadCityPages(),
  component: AfishaPage,
});

function AfishaPage() {
  const pages = Route.useLoaderData();
  return (
    <div>
      <Kicker>Афиша</Kicker>
      <h1 className="mt-2 font-serif text-4xl text-navy">Что будет в городе</h1>
      <p className="mt-3 max-w-2xl text-muted">
        Дата, место, кто проводит. Без этого карточка не выходит.
      </p>
      {pages.events.length ? (
        <ul className="mt-8 grid gap-4 sm:grid-cols-2">
          {pages.events.map((event) => (
            <EventCard key={event.id} event={event} />
          ))}
        </ul>
      ) : (
        <p className="mt-8 text-muted">{pages.emptyEvents}</p>
      )}
    </div>
  );
}

function EventCard({ event }: { event: EventView }) {
  const extra = [event.weekday, event.time, event.price, event.age].filter(Boolean).join(", ");
  const body = (
    <>
      <p className="font-serif text-3xl text-brick">
        {event.day}
        {event.month ? ` ${event.month}` : ""}
      </p>
      <h2 className="mt-2 font-serif text-2xl">{event.title}</h2>
      {event.place ? <p className="mt-2 text-muted">{event.place}</p> : null}
      {extra ? <p className="mt-1 text-sm text-muted">{extra}</p> : null}
      {event.also ? <p className="mt-1 text-sm text-muted">{event.also}</p> : null}
    </>
  );
  return (
    <li className="border border-line p-5">
      {event.href ? (
        <a
          href={event.href}
          target={event.external ? "_blank" : undefined}
          rel={event.external ? "noreferrer" : undefined}
          className="block"
          style={{ color: "inherit", textDecoration: "none" }}
        >
          {body}
        </a>
      ) : (
        body
      )}
    </li>
  );
}
