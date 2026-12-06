import { createFileRoute } from "@tanstack/react-router";
import { Kicker } from "@/components/site-shell";

export const Route = createFileRoute("/about")({ component: AboutPage });

function AboutPage() {
  return (
    <article className="mx-auto max-w-2xl">
      <Kicker>О редакции</Kicker>
      <h1 className="mt-2 font-serif text-4xl text-navy">Зачем этот сайт</h1>
      <div className="mt-6 space-y-4 text-lg leading-relaxed">
        <p>
          «Красноармейск Сегодня» — каркас городского информационного выпуска. Не паблик «подслушано» и не сайт администрации.
        </p>
        <p>
          В номере: новости города, ЖКХ, транспорт, афиша, объявления и справочник. Политические колонки и анонимные сплетни в формат не входят.
        </p>
        <p>
          Сейчас на страницах учебные тексты, чтобы было видно, как устроена газета. Фото города подключим отдельно, когда будет утверждённый кадр Московских ворот.
        </p>
      </div>
    </article>
  );
}
