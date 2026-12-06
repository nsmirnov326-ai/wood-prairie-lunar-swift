import { createFileRoute, Link } from "@tanstack/react-router";
import { OUTAGES, articlesBy, formatDate } from "@/lib/content";
import { Kicker } from "@/components/site-shell";

export const Route = createFileRoute("/zhkh")({ component: ZhkhPage });

function ZhkhPage() {
  const items = articlesBy("zhkh");
  return (
    <div>
      <Kicker>ЖКХ и благоустройство</Kicker>
      <h1 className="mt-2 font-serif text-4xl text-navy">Отключения и дворы</h1>
      <p className="mt-3 max-w-2xl text-muted">
        Сюда попадут только проверенные сообщения: вода, свет, тепло, ремонт двора. Ниже — форма карточки и учебные строки.
      </p>
      <ul className="mt-8 grid gap-4 sm:grid-cols-3">
        {OUTAGES.map((item) => (
          <li key={item.title} className="border border-line bg-paper p-4">
            <p className="text-xs font-semibold tracking-widest text-brick uppercase">{item.title}</p>
            <p className="mt-2 font-medium">{item.place}</p>
            <p className="mt-1 text-sm text-muted">{item.when}</p>
          </li>
        ))}
      </ul>
      <ul className="mt-10 divide-y divide-line">
        {items.map((a) => (
          <li key={a.slug} className="py-5">
            <h2 className="font-serif text-2xl">
              <Link to="/news/$slug" params={{ slug: a.slug }} className="hover:text-brick">
                {a.title}
              </Link>
            </h2>
            <p className="mt-2 text-muted">{a.lead}</p>
            <p className="mt-1 text-sm text-muted tabular-nums">{formatDate(a.date)}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
