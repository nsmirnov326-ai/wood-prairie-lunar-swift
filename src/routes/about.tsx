import { createFileRoute } from "@tanstack/react-router";
import { IssueFrame } from "@/components/paper";
import { loadCityPages } from "@/lib/city-pages";
import css from "../vypusk.css?raw";

export const Route = createFileRoute("/about")({
  loader: () => loadCityPages(),
  component: AboutPage,
});

function AboutPage() {
  const pages = Route.useLoaderData();
  return (
    <>
      <style>{css}</style>
      <IssueFrame pages={pages} homeHash={false}>
        <article className="pg story">
          <p className="rub">О редакции</p>
          <h1>Зачем этот сайт</h1>
          <div className="body">
            <p>
              «Красноармейск Рядом» — каркас городского информационного выпуска. Не паблик «подслушано» и не сайт
              администрации.
            </p>
            <p>
              В номере: новости города, ЖКХ, транспорт, афиша, объявления и справочник. Политические колонки и анонимные
              сплетни в формат не входят.
            </p>
            <p>
              Сейчас на страницах учебные тексты, чтобы было видно, как устроена газета. Фото города подключим отдельно,
              когда будет утверждённый кадр Московских ворот.
            </p>
          </div>
        </article>
      </IssueFrame>
    </>
  );
}
