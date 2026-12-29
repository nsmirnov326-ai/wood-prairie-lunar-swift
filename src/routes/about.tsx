import { createFileRoute } from "@tanstack/react-router";
import { IssueFrame } from "@/components/paper";
import { GATE_SVG } from "@/components/paper-mark";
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
        <article className="pg story about-page">
          <div className="rub">О редакции</div>
          <h1>Зачем этот сайт</h1>
          <p>
            «Красноармейск Рядом» — каркас городского информационного выпуска. Не паблик «подслушано» и не сайт администрации.
          </p>
          <p>
            В номере: новости города, ЖКХ, транспорт, афиша, объявления и справочник. Политические колонки и анонимные сплетни в формат не входят.
          </p>
          <p>
            Сейчас на страницах учебные тексты, чтобы было видно, как устроена газета. Фото города подключим отдельно, когда будет утверждённый кадр Московских ворот.
          </p>
          <figure className="about-hero">
            <svg
              viewBox="0 0 1000 700"
              preserveAspectRatio="xMidYMid meet"
              role="img"
              aria-label="Московские ворота Вознесенской мануфактуры, 1878 год"
              dangerouslySetInnerHTML={{ __html: GATE_SVG }}
            />
            <figcaption>Московские ворота Вознесенской мануфактуры, 1878 год. Заречный тупик.</figcaption>
          </figure>
          <section className="about-contact" id="contact">
            <h2>Для бизнеса и мастеров</h2>
            <p>
              Коммерческие объявления, услуги, аренда, вакансии и реклама размещаются платно по договорённости с редакцией, с оформлением маркировки erid.
              Условия — на странице <a href="/terms">«Условия размещения объявлений»</a>.
            </p>
          </section>
        </article>
      </IssueFrame>
    </>
  );
}
