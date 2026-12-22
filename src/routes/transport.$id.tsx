import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { IssueFrame } from "@/components/paper";
import { directionLabel, intervalLine, routeEnds, stopsWord, type BusRoute, type BusStop } from "@/lib/bus";
import { loadBusRoute } from "@/lib/bus-page";
import { loadCityPages } from "@/lib/city-pages";
import css from "../vypusk.css?raw";

export const Route = createFileRoute("/transport/$id")({
  loader: async ({ params }) => {
    const [pages, route] = await Promise.all([loadCityPages(), loadBusRoute({ data: { id: params.id } })]);
    return { pages, route };
  },
  component: RoutePage,
});

function stopsOf(route: BusRoute, back: boolean): BusStop[] {
  const chosen = back ? route.back : route.forward;
  return chosen.length ? chosen : route.forward;
}

function shown(value: string | undefined): string {
  const text = value?.trim();
  return text && text !== "—" ? text : "—";
}

function RoutePage() {
  const { pages, route } = Route.useLoaderData();
  const [back, setBack] = useState(false);
  if (!route) {
    return (
      <>
        <style>{css}</style>
        <IssueFrame pages={pages} current="transport" homeHash={false}>
          <article className="pg">
            <p>
              <a href="/transport">← Назад к маршрутам</a>
            </p>
            <h1>Маршрут не найден</h1>
          </article>
        </IssueFrame>
      </>
    );
  }
  const stops = stopsOf(route, back);
  return (
    <>
      <style>{css}</style>
      <IssueFrame pages={pages} current="transport" homeHash={false}>
        <article className="pg">
          <p>
            <a href="/transport">← Назад к маршрутам</a>
          </p>
          <div className="route-head">
            <span className="rt">{route.number}</span>
            <h1>
              {directionLabel(route, back)} · {routeEnds(route, back)}
            </h1>
          </div>
          <div className="ride">
            <div>
              <b>Номер</b>
              {route.number}
            </div>
            <div>
              <b>Направление</b>
              {routeEnds(route, back)}
            </div>
            <div>
              <b>Остановки</b>
              {stops.length ? stopsWord(stops.length) : "—"}
            </div>
            <div>
              <b>В пути</b>
              {shown(route.travelTime)}
            </div>
            <div>
              <b>Интервал</b>
              {intervalLine(route)}
            </div>
            <div>
              <b>Часы работы</b>
              {shown(route.hours)}
            </div>
            <div>
              <b>Примечание</b>
              {shown(route.note)}
            </div>
          </div>
          <div className="tabs">
            <button type="button" aria-pressed={!back} onClick={() => setBack(false)}>
              Из Красноармейска
            </button>
            <button type="button" aria-pressed={back} onClick={() => setBack(true)}>
              В Красноармейск
            </button>
          </div>
          {stops.length ? (
            <ol className="line">
              {stops.map((stop, index) => (
                <li key={`${stop.name}-${index}`} className={index === 0 || index === stops.length - 1 ? "end" : ""}>
                  {stop.name}
                </li>
              ))}
            </ol>
          ) : (
            <p className="none">Остановки ещё не заполнены.</p>
          )}
          <p className="ref">Информация носит справочный характер. Актуальные изменения уточняйте у перевозчика.</p>
        </article>
      </IssueFrame>
    </>
  );
}
