import { createFileRoute, stripSearchParams } from "@tanstack/react-router";
import { ArchiveCards } from "@/components/archive-cards";
import { IssueFrame } from "@/components/paper";
import { loadSearchPage } from "@/lib/archive/pages";
import { parseSearchQuery } from "@/lib/archive/query";
import { loadCityPages } from "@/lib/city-pages";
import css from "../vypusk.css?raw";

export const Route = createFileRoute("/search")({
  validateSearch: (search: Record<string, unknown>) => ({
    q: parseSearchQuery(search),
  }),
  search: {
    middlewares: [stripSearchParams({ q: "" })],
  },
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const [pages, data] = await Promise.all([
      loadCityPages(),
      loadSearchPage({ data: deps }),
    ]);
    return { pages, data };
  },
  component: SearchPage,
});

function SearchPage() {
  const { pages, data } = Route.useLoaderData();
  const quiet = !data.enabled
    ? "Поиск появится, когда к выпуску подключена база. Лента на главной работает как раньше."
    : data.unavailable
      ? "Поиск сейчас не открывается. Лента на главной работает как раньше."
      : !data.query
        ? "Введите слово: улицу, отключение, название события."
        : data.items.length === 0
          ? "Ничего не нашли. Попробуйте другое слово или часть улицы."
          : "";
  return (
    <>
      <style>{css}</style>
      <IssueFrame pages={pages} archive={data.enabled} query={data.query}>
        <div className="pg">
          <h1>Поиск</h1>
          <p className="lead">
            {data.query
              ? `«${data.query}» — по словам и по свежести.`
              : "Ищем по архиву: слова склоняются, часть улицы тоже находится."}
          </p>
          {quiet ? <p className="none">{quiet}</p> : <ArchiveCards items={data.items} />}
        </div>
      </IssueFrame>
    </>
  );
}
