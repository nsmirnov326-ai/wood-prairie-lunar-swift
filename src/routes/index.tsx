import { pageHead, SEO_PAGES } from "@/lib/seo";
import { createFileRoute } from "@tanstack/react-router";
import { Paper } from "@/components/paper";
import { loadArchiveFlag } from "@/lib/archive/pages";
import { loadAdminFlag } from "@/lib/admin/flag";
import { loadCityPages } from "@/lib/city-pages";
import css from "../vypusk.css?raw";

export const Route = createFileRoute("/")({
  head: () => pageHead(SEO_PAGES.home),
  loader: async () => {
    const [pages, archive, admin] = await Promise.all([
      loadCityPages(),
      loadArchiveFlag().catch(() => false),
      loadAdminFlag().catch(() => false),
    ]);
    return { pages, archive, admin };
  },
  component: Home,
});

function Home() {
  const { pages, archive, admin } = Route.useLoaderData();
  return (
    <>
      <style>{css}</style>
      <Paper pages={pages} archive={archive} admin={admin} />
    </>
  );
}
