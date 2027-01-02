export const SITE_URL = "https://krasnoarmeyskryadom.ru";
export const SITE_NAME = "Красноармейск Рядом";
export const DEFAULT_OG_IMAGE = `${SITE_URL}/og.jpg`;

export type PageSeo = {
  title: string;
  description: string;
  path: string;
  image?: string | null;
  type?: "website" | "article";
};

export function pageHead(seo: PageSeo) {
  const url = `${SITE_URL}${seo.path.startsWith("/") ? seo.path : `/${seo.path}`}`;
  const image =
    seo.image && /^https?:\/\//i.test(seo.image)
      ? seo.image
      : seo.image && seo.image.startsWith("/")
        ? `${SITE_URL}${seo.image}`
        : DEFAULT_OG_IMAGE;

  return {
    meta: [
      { title: seo.title },
      { name: "description", content: seo.description },
      { property: "og:type", content: seo.type ?? "website" },
      { property: "og:title", content: seo.title },
      { property: "og:description", content: seo.description },
      { property: "og:url", content: url },
      { property: "og:image", content: image },
      { name: "twitter:title", content: seo.title },
      { name: "twitter:description", content: seo.description },
      { name: "twitter:image", content: image },
    ],
    links: [{ rel: "canonical", href: url }],
  };
}

export function trimMetaDescription(text: string, max = 155): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > 80 ? cut.slice(0, space) : cut).replace(/[.,;:!?—-]+$/, "")}…`;
}

export const SEO_PAGES = {
  home: {
    title: "Красноармейск Рядом — новости Красноармейска, ЖКХ, транспорт и афиша",
    description:
      "Главные новости Красноармейска (Пушкинский округ, Московская область): отключения ЖКХ, погода, маршруты транспорта, афиша событий и соседская доска объявлений.",
    path: "/",
  },
  zhkh: {
    title: "ЖКХ и отключения в Красноармейске — вода, свет, отопление | Красноармейск Рядом",
    description:
      "Актуальные отключения воды, света и отопления в Красноармейске по улицам, плановые работы ЖКХ и аварийные службы города.",
    path: "/zhkh",
  },
  transport: {
    title: "Транспорт Красноармейска — автобусы, маршруты и остановки | Красноармейск Рядом",
    description:
      "Городские и пригородные маршруты Красноармейска: схемы остановок, направления на Пушкино и Москву, изменения движения.",
    path: "/transport",
  },
  afisha: {
    title: "Афиша Красноармейска — события, концерты и выходные | Красноармейск Рядом",
    description:
      "Куда сходить в Красноармейске: расписание мероприятий, концертов, спектаклей и детских программ в ГДК, ДК им. Ленина и лесопарке.",
    path: "/afisha",
  },
  ads: {
    title: "Объявления Красноармейска — соседская доска | Красноармейск Рядом",
    description:
      "Бесплатная соседская доска Красноармейска: находки и потери, «Отдам даром», помощь соседей и личные вещи от жителей города.",
    path: "/ads",
  },
  directory: {
    title: "Справочник Красноармейска — экстренные службы и телефоны | Красноармейск Рядом",
    description:
      "Полезные телефоны и адреса Красноармейска: аварийные службы, ЖКХ, медицина, администрация и городские учреждения.",
    path: "/directory",
  },
  about: {
    title: "О ресурсе «Красноармейск Рядом» — контакты и размещение рекламы",
    description:
      "Городской информационный выпуск Красноармейска при поддержке Kumazor: контакты разработчика, связь по новостям и размещение рекламы.",
    path: "/about",
  },
} as const;
