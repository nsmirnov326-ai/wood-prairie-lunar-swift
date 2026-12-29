import { createFileRoute } from "@tanstack/react-router";
import { IssueFrame } from "@/components/paper";
import { loadCityPages } from "@/lib/city-pages";
import { eventMeta, type EventView } from "@/lib/digest-view";
import css from "../vypusk.css?raw";

export const Route = createFileRoute("/afisha")({
  loader: () => loadCityPages(),
  component: AfishaPage,
});

function AfishaPage() {
  const pages = Route.useLoaderData();
  return (
    <>
      <style>{css}</style>
      <IssueFrame pages={pages} current="afisha" homeHash={false}>
        <div className="pg evs">
          <h1>Афиша</h1>
          <p className="lead">Дата, место, кто проводит. Без этого карточка не выходит.</p>
          {pages.events.length ? (
            pages.events.map((event) => <EventCard key={event.id} event={event} />)
          ) : (
            <p className="none">{pages.emptyEvents}</p>
          )}
        </div>
      </IssueFrame>
    </>
  );
}

function EventCard({ event }: { event: EventView }) {
  const extra = eventMeta(event);
  const body = (
    <>
      <div className={event.month ? "dd" : "dd ask"}>
        {event.day}
        {event.month ? <small>{event.month}</small> : null}
      </div>
      <div>
        <b>{event.title}</b>
        {event.place ? <div className="mt">{event.place}</div> : null}
        {extra ? <div className="mt">{extra}</div> : null}
        {event.also ? <div className="mt">{event.also}</div> : null}
      </div>
    </>
  );
  return (
    <div className="ev">
      {event.href ? (
        <a
          href={event.href}
          target={event.external ? "_blank" : undefined}
          rel={event.external ? "noreferrer" : undefined}
          style={{ color: "inherit", textDecoration: "none", display: "contents" }}
        >
          {body}
        </a>
      ) : (
        body
      )}
    </div>
  );
}
