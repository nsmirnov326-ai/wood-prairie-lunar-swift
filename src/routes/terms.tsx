import { createFileRoute } from "@tanstack/react-router";
import { IssueFrame } from "@/components/paper";
import { loadCityPages } from "@/lib/city-pages";
import css from "../vypusk.css?raw";

export const Route = createFileRoute("/terms")({
  loader: () => loadCityPages(),
  component: Terms,
});

function Terms() {
  const pages = Route.useLoaderData();
  return (
    <>
      <style>{css}</style>
      <IssueFrame pages={pages} homeHash={false}>
        <article className="pg">
          <h1>Условия использования</h1>
          <p>Новости собраны по материалам открытых источников и пересказаны редакцией. Это не официальная публикация органов власти.</p>
          <h2>Объявления</h2>
          <p>Нельзя публиковать запрещённые товары, чужие персональные данные, оскорбления и рекламу под видом частного объявления. Редакция может снять объявление без объяснения. Автор отвечает за свой текст.</p>
          <h2>Материалы сайта</h2>
          <p>Пересказ можно цитировать со ссылкой на «Красноармейск Сегодня». Исходные публикации остаются у их авторов.</p>
        </article>
      </IssueFrame>
    </>
  );
}
