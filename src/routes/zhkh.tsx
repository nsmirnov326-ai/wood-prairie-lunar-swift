import { createFileRoute } from "@tanstack/react-router";
import { IssueFrame } from "@/components/paper";
import { loadCityPages } from "@/lib/city-pages";
import { outageWhen, type NewsView, type OutageView } from "@/lib/digest-view";
import css from "../vypusk.css?raw";

export const Route = createFileRoute("/zhkh")({
  loader: () => loadCityPages(),
  component: ZhkhPage,
});

function ZhkhPage() {
  const pages = Route.useLoaderData();
  return (
    <>
      <style>{css}</style>
      <IssueFrame pages={pages} current="zhkh" homeHash={false}>
        <div className="pg">
          <p className="rub">ЖКХ и благоустройство</p>
          <h1>Отключения и дворы</h1>
          <p className="lead">
            {pages.origin === "static"
              ? "Сюда попадут только проверенные сообщения: вода, свет, тепло, ремонт двора. Ниже — форма карточки и учебные строки."
              : "Вода, свет и тепло — как написали городская лента и службы. Повтор одного сообщения не дублируем."}
          </p>
          {pages.outages.length ? (
            <div className="cards">
              {pages.outages.map((item) => (
                <OutageCard key={item.id} item={item} />
              ))}
            </div>
          ) : (
            <p className="none">{pages.emptyOutages}</p>
          )}
          {pages.notices.length ? (
            <div>
              {pages.notices.map((item) => (
                <Notice key={item.id} item={item} />
              ))}
            </div>
          ) : null}
        </div>
      </IssueFrame>
    </>
  );
}

function OutageCard({ item }: { item: OutageView }) {
  const when = outageWhen(item);
  const body = (
    <>
      <div className="sh">
        <b>{item.title}</b>
      </div>
      {item.place ? <p>{item.place}</p> : null}
      {when ? <div className="mt">{when}</div> : null}
      {item.note ? <div className="mt">{item.note}</div> : null}
      {item.also ? <div className="mt">{item.also}</div> : null}
    </>
  );
  return (
    <div className="slip" style={{ ["--c" as string]: item.color }}>
      {item.href ? (
        <a
          href={item.href}
          target={item.external ? "_blank" : undefined}
          rel={item.external ? "noreferrer" : undefined}
          style={{ color: "inherit", textDecoration: "none" }}
        >
          {body}
        </a>
      ) : (
        body
      )}
    </div>
  );
}

function Notice({ item }: { item: NewsView }) {
  return (
    <div className="it" style={{ gridTemplateColumns: "1fr" }}>
      <span>
        <span className="rub">{item.kicker}</span>
        <h3>
          <StoryTitle item={item} />
        </h3>
        <span className="mt">{item.lead}</span>
        {item.also ? <span className="mt">{item.also}</span> : null}
        <span className="mt">
          {item.when}
          {item.sourceTitle ? ` · ${item.sourceTitle}` : ""}
        </span>
      </span>
    </div>
  );
}

function StoryTitle({ item }: { item: NewsView }) {
  if (!item.href) return <span>{item.title}</span>;
  return (
    <a
      href={item.href}
      target={item.external ? "_blank" : undefined}
      rel={item.external ? "noreferrer" : undefined}
      style={{ color: "inherit", textDecoration: "none" }}
    >
      {item.title}
    </a>
  );
}
