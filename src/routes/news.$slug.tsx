import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { findArticle, formatDate } from "@/lib/content";
import { Kicker } from "@/components/site-shell";

export const Route = createFileRoute("/news/$slug")({
  loader: ({ params }) => {
    const article = findArticle(params.slug);
    if (!article) throw notFound();
    return article;
  },
  component: ArticlePage,
  notFoundComponent: () => (
    <div>
      <h1 className="font-serif text-3xl text-navy">Материал не найден</h1>
      <Link to="/" className="mt-4 inline-block text-brick">
        На главную
      </Link>
    </div>
  ),
});

function ArticlePage() {
  const article = Route.useLoaderData();
  return (
    <article className="mx-auto max-w-2xl">
      <Kicker>{article.kicker}</Kicker>
      <h1 className="mt-2 font-serif text-4xl leading-tight text-navy">{article.title}</h1>
      <p className="mt-3 text-sm text-muted tabular-nums">{formatDate(article.date)} · учебный текст</p>
      <p className="mt-6 text-xl leading-relaxed">{article.lead}</p>
      <div className="mt-6 space-y-4 text-lg leading-relaxed">
        {article.body.map((p) => (
          <p key={p}>{p}</p>
        ))}
      </div>
    </article>
  );
}
