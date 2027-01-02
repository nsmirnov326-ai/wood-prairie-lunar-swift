import { pageHead, SEO_PAGES } from "@/lib/seo";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Kicker } from "@/components/site-shell";
import { loadCityPages } from "@/lib/city-pages";
import { outageWhen, type NewsView, type OutageView } from "@/lib/digest-view";

export const Route = createFileRoute("/zhkh")({
  head: () => pageHead(SEO_PAGES.zhkh),
  loader: () => loadCityPages(),
  component: ZhkhPage,
});

function ZhkhPage() {
  const pages = Route.useLoaderData();
  return (
    <div>
      <Kicker>ЖКХ и благоустройство</Kicker>
      <h1 className="mt-2 font-serif text-4xl text-navy">Отключения и дворы</h1>
      <p className="mt-3 max-w-2xl text-muted">
        {pages.origin === "static"
          ? "Сюда попадут только проверенные сообщения: вода, свет, тепло, ремонт двора. Ниже — форма карточки и учебные строки."
          : "Вода, свет и тепло — как написали городская лента и службы. Повтор одного сообщения не дублируем."}
      </p>
      {pages.outages.length ? (
        <ul className="mt-8 grid gap-4 sm:grid-cols-3">
          {pages.outages.map((item) => (
            <OutageCard key={item.id} item={item} />
          ))}
        </ul>
      ) : (
        <p className="mt-8 text-muted">{pages.emptyOutages}</p>
      )}
      {pages.notices.length ? (
        <ul className="mt-10 divide-y divide-line">
          {pages.notices.map((item) => (
            <Notice key={item.id} item={item} />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function OutageCard({ item }: { item: OutageView }) {
  const when = outageWhen(item);
  const body = (
    <>
      <p className="text-xs font-semibold tracking-widest text-brick uppercase">{item.title}</p>
      {item.place ? <p className="mt-2 font-medium">{item.place}</p> : null}
      {when ? <p className="mt-1 text-sm text-muted">{when}</p> : null}
      {item.note ? <p className="mt-1 text-sm text-muted">{item.note}</p> : null}
      {item.also ? <p className="mt-1 text-sm text-muted">{item.also}</p> : null}
    </>
  );
  return (
    <li className="border border-line bg-paper p-4">
      {item.href ? (
        <a
          href={item.href}
          target={item.external ? "_blank" : undefined}
          rel={item.external ? "noreferrer" : undefined}
          className="block"
          style={{ color: "inherit", textDecoration: "none" }}
        >
          {body}
        </a>
      ) : (
        body
      )}
    </li>
  );
}

function Notice({ item }: { item: NewsView }) {
  return (
    <li className="py-5">
      <h2 className="font-serif text-2xl">
        <StoryTitle item={item} />
      </h2>
      <p className="mt-2 text-muted">{item.lead}</p>
      {item.also ? <p className="mt-1 text-sm text-muted">{item.also}</p> : null}
      <p className="mt-1 text-sm text-muted tabular-nums">
        {item.when}
        {item.sourceTitle ? ` · ${item.sourceTitle}` : ""}
      </p>
    </li>
  );
}

function StoryTitle({ item }: { item: NewsView }) {
  const className = "hover:text-brick";
  if (!item.href) return <span>{item.title}</span>;
  if (item.href.startsWith("/news/")) {
    return (
      <Link
        to="/news/$slug"
        params={{ slug: item.href.slice("/news/".length) }}
        className={className}
      >
        {item.title}
      </Link>
    );
  }
  return (
    <a
      href={item.href}
      className={className}
      target={item.external ? "_blank" : undefined}
      rel={item.external ? "noreferrer" : undefined}
    >
      {item.title}
    </a>
  );
}
