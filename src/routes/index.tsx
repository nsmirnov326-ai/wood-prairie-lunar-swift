import { createFileRoute } from "@tanstack/react-router";
import { Paper } from "@/components/paper";
import { loadArchiveFlag } from "@/lib/archive/pages";
import { loadCityPages } from "@/lib/city-pages";
import css from "../vypusk.css?raw";

export const Route = createFileRoute("/")({
  loader: async () => {
    const [pages, archive] = await Promise.all([
      loadCityPages(),
      loadArchiveFlag().catch(() => false),
    ]);
    return { pages, archive };
  },
  component: Home,
});

function Home() {
  const { pages, archive } = Route.useLoaderData();
  return (
    <>
      <style>{css}</style>
      <Paper pages={pages} archive={archive} />
    </>
  );
}
