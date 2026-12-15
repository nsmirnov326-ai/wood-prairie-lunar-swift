import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { IssueFrame } from "@/components/paper";
import { isWeekend, nextBus, routeEnds, type BusRoute, type BusStop } from "@/lib/bus";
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
        <IssueFrame pages={pages} homeHash={false}>
          <article className="pg">
            <h1>Маршрут не найден</h1>
            <p className="none">Расписание ещё не заполнено.</p>
            <Link to="/">На главную</Link>
          </article>
        </IssueFrame>
      </>
    );
  }
  const stops = stopsOf(route, back);
  const times = weekend ? route.weekend : route.weekday;
  const next = times.length ? nextBus(times, now) : null;
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Moscow", hour: "2-digit", hourCycle: "h23" }).format(now),
  );
  return (
    <>
      <style>{css}</style>
      <IssueFrame pages={pages} homeHash={false}>
        <article className="pg">
          <p>
            <a href="/#transport">← Назад</a>
          </p>
          <h1>
            {route.number}. {routeEnds(route, back)}
          </h1>
          <p>
            <button className="btn ghost" type="button" onClick={() => setBack((value) => !value)}>
              {back ? "Обратно" : "Туда"}
            </button>{" "}
            <button className="btn ghost" type="button" onClick={() => setWeekend((value) => !value)}>
              {weekend ? "Выходные" : "Будни"}
            </button>
          </p>
          {next ? <p className="lead">Следующий автобус через {next.minutes} мин, в {next.time}</p> : <p className="none">Расписание ещё не заполнено.</p>}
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
          {times.length ? (
            <p>
              {times.map((time) => (
                <span key={time} className={Number(time.slice(0, 2)) === hour ? "chip now" : "chip"}>
                  {time}
                </span>
              ))}
            </p>
          ) : null}
          <RouteMap stops={stops} />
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
