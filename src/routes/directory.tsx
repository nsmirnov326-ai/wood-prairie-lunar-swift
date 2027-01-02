import { pageHead, SEO_PAGES } from "@/lib/seo";
import { createFileRoute } from "@tanstack/react-router";
import { DIRECTORY } from "@/lib/content";
import { Kicker } from "@/components/site-shell";

export const Route = createFileRoute("/directory")({
  head: () => pageHead(SEO_PAGES.directory), component: DirectoryPage });

function DirectoryPage() {
  return (
    <div>
      <Kicker>Справочник</Kicker>
      <h1 className="mt-2 font-serif text-4xl text-navy">Куда звонить</h1>
      <p className="mt-3 max-w-2xl text-muted">
        Базовые контакты городского округа. Перед визитом сверьте часы по телефону: режим мог измениться.
      </p>
      <ul className="mt-8 divide-y divide-line border-y border-line">
        {DIRECTORY.map((row) => (
          <li key={row.name} className="grid gap-2 py-5 sm:grid-cols-[1.2fr_1fr_auto] sm:items-baseline">
            <div>
              <h2 className="font-serif text-2xl">{row.name}</h2>
              <p className="text-muted">{row.address}</p>
            </div>
            <p className="text-sm text-muted">{row.hours}</p>
            <a href={`tel:${row.phone.replace(/[^\d+]/g, "")}`} className="font-semibold text-navy tabular-nums">
              {row.phone}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
