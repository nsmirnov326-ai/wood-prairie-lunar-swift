import { createFileRoute } from "@tanstack/react-router";
import { Paper } from "@/components/paper";
import { loadCityPages } from "@/lib/city-pages";
import css from "../vypusk.css?raw";

export const Route = createFileRoute("/")({
  loader: () => loadCityPages(),
  component: Home,
});

function Home() {
  const pages = Route.useLoaderData();
  return (
    <>
      <style>{css}</style>
      <Paper pages={pages} />
    </>
  );
}
