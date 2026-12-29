import { createFileRoute } from "@tanstack/react-router";
import { DIRECTORY } from "@/lib/content";
import { IssueFrame } from "@/components/paper";
import { loadCityPages } from "@/lib/city-pages";
import css from "../vypusk.css?raw";

export const Route = createFileRoute("/directory")({
  loader: () => loadCityPages(),
  component: DirectoryPage,
});

function DirectoryPage() {
  const pages = Route.useLoaderData();
  return (
    <>
      <style>{css}</style>
      <IssueFrame pages={pages} current="info" homeHash={false}>
        <div className="pg">
          <p className="rub">Справочник</p>
          <h1>Куда звонить</h1>
          <p className="lead">
            Базовые контакты городского округа. Перед визитом сверьте часы по телефону: режим мог измениться.
          </p>
          <div className="cards">
            {DIRECTORY.map((row) => (
              <div className="slip" key={row.name} style={{ ["--c" as string]: "#1E3A52" }}>
                <div className="sh">
                  <b>{row.name}</b>
                </div>
                <div className="tm sm">{row.address}</div>
                <div className="mt">{row.hours}</div>
                <p>
                  <a href={`tel:${row.phone.replace(/[^\d+]/g, "")}`}>{row.phone}</a>
                </p>
              </div>
            ))}
          </div>
        </div>
      </IssueFrame>
    </>
  );
}
