import { pageHead, SEO_PAGES } from "@/lib/seo";
import { createFileRoute } from "@tanstack/react-router";
import { IssueFrame } from "@/components/paper";
import { GATE_SVG } from "@/components/paper-mark";
import { loadCityPages } from "@/lib/city-pages";
import css from "../vypusk.css?raw";

export const Route = createFileRoute("/about")({
  head: () => pageHead(SEO_PAGES.about),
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
          <div className="rub">О ресурсе</div>
          <h1>Красноармейск Рядом</h1>
          <p>
            «Красноармейск Рядом» — городской информационный выпуск Красноармейска. Не паблик «подслушано» и не сайт администрации, а спокойная ежедневная сводка того, что важно жителям.
          </p>
          <p>
            В выпуске собраны новости города, ЖКХ и отключения, транспорт, афиша, бесплатная соседская доска объявлений и городской справочник. Сайт работает при поддержке{" "}
            <a href="https://kumazor.ru/" target="_blank" rel="noreferrer">
              Kumazor
            </a>
            .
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
            <h2>Связь и размещение рекламы</h2>
            <p>
              Разработчик ресурса — <strong>Смирнов Н.М.</strong> По вопросам новостей, ошибок на сайте, коммерческих объявлений и рекламы с маркировкой erid пишите напрямую:
            </p>
            <div className="about-contact-links">
              <a
                className="about-contact-btn"
                href="https://t.me/MuDDrecc"
                target="_blank"
                rel="noreferrer"
              >
                Написать в Telegram (@MuDDrecc)
              </a>
              <a className="about-contact-btn sec" href="mailto:muddrecc@gmail.com">
                muddrecc@gmail.com
              </a>
            </div>
            <p style={{ marginTop: "12px", fontSize: ".9rem" }}>
              Правила и условия размещения объявлений — на странице <a href="/terms">«Правила сайта»</a>.
            </p>
          </section>
        </article>
      </IssueFrame>
    </>
  );
}
