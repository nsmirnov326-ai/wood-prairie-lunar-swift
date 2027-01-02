import { pageHead, SEO_PAGES } from "@/lib/seo";
import { createFileRoute, Outlet, useRouterState } from "@tanstack/react-router";
import { IssueFrame, Transport } from "@/components/paper";
import { loadCityPages } from "@/lib/city-pages";
import css from "../vypusk.css?raw";

export const Route = createFileRoute("/transport")({
  head: () => pageHead(SEO_PAGES.transport),
  loader: () => loadCityPages(),
  component: TransportPage,
});

function TransportPage() {
  const pages = Route.useLoaderData();
  const path = useRouterState({ select: (state) => state.location.pathname }).replace(/\/$/, "");
  if (path !== "/transport") return <Outlet />;
  return (
    <>
      <style>{css}</style>
      <IssueFrame pages={pages} current="transport" homeHash={false}>
        <Transport pages={pages} />
      </IssueFrame>
    </>
  );
}
