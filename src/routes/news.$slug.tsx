import { createFileRoute } from "@tanstack/react-router";
import { findArticle, formatDate } from "@/lib/content";
import { IssueFrame } from "@/components/paper";
import { loadCityPages } from "@/lib/city-pages";
import css from "../vypusk.css?raw";

export const Route = createFileRoute("/news/$slug")({
  loader: async ({ params }) => {
    const [pages, article] = await Promise.all([loadCityPages(), Promise.resolve(findArticle(params.slug))]);
    return { pages, article: article ?? null };
  },
  component: ArticlePage,
});

function ArticlePage() {
  const { pages, article } = Route.useLoaderData();
  if (!article) {
    return (
      <>
        <style>{css}</style>
        <IssueFrame pages={pages} homeHash={false}>
          <article className="pg story">
            <h1>Материал не найден</h1>
            <p>
              <a className="back" href="/">
                На главную
              </a>
            </p>
          </article>
        </IssueFrame>
      </>
    );
  }
  return (
    <>
      <style>{css}</style>
      <IssueFrame pages={pages} homeHash={false}>
        <article className="pg story">
          <a className="back" href="/">
            ← Назад
          </a>
          <p className="rub">{article.kicker}</p>
          <h1>{article.title}</h1>
          <p className="mt">{formatDate(article.date)} · учебный текст</p>
          <p className="lead">{article.lead}</p>
          <div className="body">
            {article.body.map((p) => (
              <p key={p} style={{ whiteSpace: "pre-line" }}>
                {p}
              </p>
            ))}
          </div>
        </article>
      </IssueFrame>
    </>
  );
}
