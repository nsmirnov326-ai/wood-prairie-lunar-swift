import { createFileRoute } from "@tanstack/react-router";
import { IssueFrame } from "@/components/paper";
import { loadCityPages } from "@/lib/city-pages";
import css from "../vypusk.css?raw";

export const Route = createFileRoute("/privacy")({
  loader: () => loadCityPages(),
  component: Privacy,
});

function Privacy() {
  const pages = Route.useLoaderData();
  return (
    <>
      <style>{css}</style>
      <IssueFrame pages={pages} homeHash={false}>
        <article className="pg">
          <h1>Политика конфиденциальности</h1>
          <p>
            Сайт «Красноармейск Сегодня» обрабатывает персональные данные только в объявлениях, которые человек
            отправляет сам. Это требования 152-ФЗ.
          </p>
          <h2>Что собирается</h2>
          <p>Текст объявления, выбранная рубрика и один контакт: телефон, почта или ссылка на соцсеть.</p>
          <h2>Зачем</h2>
          <p>Чтобы показать объявление другим читателям и дать им способ связаться с автором.</p>
          <h2>Срок</h2>
          <p>Объявление хранится 30 дней и затем удаляется. Телефон не печатается открыто: его видно только после нажатия «Показать телефон».</p>
          <h2>Удаление</h2>
          <p>Автор может попросить удалить объявление раньше срока через редакцию. Запрос выполняется вручную.</p>
        </article>
      </IssueFrame>
    </>
  );
}
