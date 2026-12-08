import { createFileRoute, stripSearchParams } from "@tanstack/react-router";
import { ArchiveCards } from "@/components/archive-cards";
import { IssueFrame } from "@/components/paper";
import { loadArchivePage } from "@/lib/archive/pages";
import { archivePageHref, monthLabel, parseArchiveQuery, RUBRICS } from "@/lib/archive/query";
import { loadCityPages } from "@/lib/city-pages";
import css from "../vypusk.css?raw";

export const Route = createFileRoute("/archive")({
  validateSearch: (search: Record<string, unknown>) => parseArchiveQuery(search),
  search: {
    middlewares: [stripSearchParams({ page: 1, rubric: "", month: "" })],
  },
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const [pages, data] = await Promise.all([loadCityPages(), loadArchivePage({ data: deps })]);
    return { pages, data };
  },
  component: ArchivePage,
});

function countWord(total: number): string {
  const mod10 = total % 10;
  const mod100 = total % 100;
  if (mod10 === 1 && mod100 !== 11) return "сообщение";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "сообщения";
  return "сообщений";
}

function ArchivePage() {
  const { pages, data } = Route.useLoaderData();
  const quiet = !data.enabled
    ? "Архив появится, когда к выпуску подключена база. Лента на главной работает как раньше."
    : data.unavailable
      ? "Архив сейчас не открывается. Лента на главной работает как раньше."
      : data.total === 0
        ? "В архиве пока пусто. Сюда попадут сообщения, которые уже прошли ленту."
        : data.items.length === 0
          ? "В этом месяце в выбранной рубрике пусто."
          : "";
  return (
    <>
      <style>{css}</style>
      <IssueFrame pages={pages} archive={data.enabled} archiveCurrent>
        <div className="pg">
          <h1>Архив</h1>
          <p className="lead">
            Старые сообщения не пропадают, когда уходят с главной. Сначала свежие.
          </p>
          {data.enabled && !data.unavailable ? (
            <form className="filters" method="get" action="/archive">
              <div>
                <label htmlFor="rubric">Рубрика</label>
                <select id="rubric" name="rubric" defaultValue={data.rubric}>
                  {RUBRICS.map((item) => (
                    <option key={item.id || "all"} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="month">Месяц</label>
                <select id="month" name="month" defaultValue={data.month}>
                  <option value="">Все месяцы</option>
                  {data.months.map((month) => (
                    <option key={month} value={month}>
                      {monthLabel(month)}
                    </option>
                  ))}
                </select>
              </div>
              <button className="btn" type="submit">
                Показать
              </button>
            </form>
          ) : null}
          {quiet ? <p className="none">{quiet}</p> : null}
          {data.items.length ? (
            <>
              <p className="mt">
                {data.total} {countWord(data.total)}
              </p>
              <ArchiveCards items={data.items} />
              {data.pages > 1 ? (
                <nav className="pager" aria-label="Страницы архива">
                  {data.page > 1 ? (
                    <a
                      href={archivePageHref({
                        page: data.page - 1,
                        rubric: data.rubric,
                        month: data.month,
                      })}
                    >
                      Назад
                    </a>
                  ) : null}
                  <span>
                    {data.page} из {data.pages}
                  </span>
                  {data.page < data.pages ? (
                    <a
                      href={archivePageHref({
                        page: data.page + 1,
                        rubric: data.rubric,
                        month: data.month,
                      })}
                    >
                      Дальше
                    </a>
                  ) : null}
                </nav>
              ) : null}
            </>
          ) : null}
        </div>
      </IssueFrame>
    </>
  );
}
