import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { IssueFrame } from "@/components/paper";
import {
  directionLabel,
  groupDepartures,
  intervalFor,
  isWeekend,
  nextBus,
  routeEnds,
  stopsWord,
  timesFor,
  type BusRoute,
  type BusStop,
} from "@/lib/bus";
import { loadBusRoute } from "@/lib/bus-page";
import { loadCityPages } from "@/lib/city-pages";
import css from "../vypusk.css?raw";
import "leaflet/dist/leaflet.css";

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
  return text ? text : "—";
}

function RoutePage() {
  const { pages, route } = Route.useLoaderData();
  const [back, setBack] = useState(false);
  const [weekend, setWeekend] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    setWeekend(isWeekend(Date.now()));
    return () => clearInterval(timer);
  }, []);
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
  const times = timesFor(route, back, weekend);
  const next = times.length ? nextBus(times, now) : null;
  const hour = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Moscow",
    hour: "2-digit",
    hourCycle: "h23",
  }).format(now);
  const groups = groupDepartures(times);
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
              <b>В пути</b>
              {shown(route.travelTime)}
            </div>
            <div>
              <b>Интервал</b>
              {intervalFor(route, weekend)}
            </div>
            <div>
              <b>Время работы</b>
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
            <button type="button" aria-pressed={!weekend} onClick={() => setWeekend(false)}>
              Будни
            </button>
            <button type="button" aria-pressed={weekend} onClick={() => setWeekend(true)}>
              Выходные
            </button>
          </div>
          {stops.length >= 18 && times.length ? (
            <p>
              <a href="#schedule">К расписанию ↓</a>
            </p>
          ) : null}
          {stops.length ? (
            <>
              <p className="mt">{stopsWord(stops.length)}</p>
              <ol className="line">
                {stops.map((stop, index) => (
                  <li key={`${stop.name}-${index}`} className={index === 0 || index === stops.length - 1 ? "end" : ""}>
                    {stop.name}
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <p className="none">Остановки ещё не заполнены.</p>
          )}
          {times.length ? (
            <section id="schedule">
              <h2>Расписание</h2>
              {next ? (
                <p className="lead">
                  Следующий автобус через {next.minutes} мин, в {next.time}
                </p>
              ) : null}
              <ol className="hours">
                {groups.map((group) => (
                  <li key={group.hour} className={group.hour === hour ? "on" : ""}>
                    <b>{group.hour}:</b>
                    <span>
                      {group.minutes.map((minute) => {
                        const stamp = `${group.hour}:${minute}`;
                        const isNext = next?.time === stamp;
                        return (
                          <span key={stamp} className={isNext ? "dep next" : "dep"}>
                            {minute}
                          </span>
                        );
                      })}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
          <RouteMap stops={stops} />
          <p className="ref">Расписание справочное — перед поездкой сверьтесь с табло или перевозчиком.</p>
        </article>
      </IssueFrame>
    </>
  );
}

function RouteMap({ stops }: { stops: BusStop[] }) {
  const points = stops.filter((stop) => typeof stop.lat === "number" && typeof stop.lon === "number");
  const key = points.map((stop) => `${stop.lat},${stop.lon}`).join("|");
  useEffect(() => {
    if (points.length < 2) return;
    const node = document.getElementById("route-map");
    if (!node) return;
    let map: { remove: () => void } | null = null;
    let dead = false;
    void import("leaflet").then((L) => {
      if (dead || !node) return;
      const view = L.map(node).setView([points[0]!.lat!, points[0]!.lon!], 13);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "© OpenStreetMap",
      }).addTo(view);
      const line = points.map((stop) => [stop.lat!, stop.lon!] as [number, number]);
      L.polyline(line, { color: "#B8432F", weight: 5 }).addTo(view);
      view.fitBounds(line);
      map = view;
    });
    return () => {
      dead = true;
      map?.remove();
    };
  }, [key]);
  if (points.length < 2) return null;
  return <div id="route-map" style={{ height: 320, marginTop: 16, border: "2px solid #1A2330" }} />;
}
