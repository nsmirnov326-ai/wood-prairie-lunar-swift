import { useEffect, useRef } from "react";
import {
  createRootRoute,
  HeadContent,
  Outlet,
  Scripts,
  useRouterState,
} from "@tanstack/react-router";
import { siteJsonLd } from "@/lib/seo";
import { AuthProvider } from "@/lib/auth/provider";
import { PreviewHostBridge } from "@/components/preview-host-bridge";
import appCss from "../styles.css?url";

const APP_NAME = "Красноармейск Рядом";
const SITE_URL = "https://krasnoarmeyskryadom.ru";
const OG_TITLE = "Красноармейск Рядом — главное в городе";
const OG_DESCRIPTION =
  "Всё важное в городе за минуту — без спама и десятков чатов. Новости, ЖКХ, погода, транспорт, афиша и соседская доска.";
const OG_IMAGE = `${SITE_URL}/og.jpg`;

const yandexMetrika = {
  type: "text/javascript",
  children: `(function(m,e,t,r,i,k,a){
    m[i]=m[i]||function(){(m[i].a=m[i].a||[]).push(arguments)};
    m[i].l=1*new Date();
    for (var j = 0; j < document.scripts.length; j++) {if (document.scripts[j].src === r) { return; }}
    k=e.createElement(t),a=e.getElementsByTagName(t)[0],k.async=1,k.src=r,a.parentNode.insertBefore(k,a)
})(window, document,'script','https://mc.yandex.ru/metrika/tag.js?id=116895040', 'ym');

ym(116895040, 'init', {ssr:true, webvisor:true, clickmap:true, ecommerce:"dataLayer", referrer: document.referrer, url: location.href, accurateTrackBounce:true, trackLinks:true});`,
};

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: APP_NAME },
      { name: "description", content: OG_DESCRIPTION },
      { name: "theme-color", content: "#B8432F" },
      { property: "og:type", content: "website" },
      { property: "og:locale", content: "ru_RU" },
      { property: "og:site_name", content: APP_NAME },
      { property: "og:title", content: OG_TITLE },
      { property: "og:description", content: OG_DESCRIPTION },
      { property: "og:url", content: `${SITE_URL}/` },
      { property: "og:image", content: OG_IMAGE },
      { property: "og:image:type", content: "image/jpeg" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      {
        property: "og:image:alt",
        content: "Красноармейск Рядом — новости, ЖКХ, погода, транспорт, афиша и соседская доска",
      },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: OG_TITLE },
      { name: "twitter:description", content: OG_DESCRIPTION },
      { name: "twitter:image", content: OG_IMAGE },
    ],
    scripts: [siteJsonLd, yandexMetrika],
    links: [
      { rel: "icon", href: "/favicon.ico", sizes: "any" },
      { rel: "icon", type: "image/png", sizes: "32x32", href: "/favicon-32x32.png" },
      { rel: "icon", type: "image/png", sizes: "16x16", href: "/favicon-16x16.png" },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/apple-touch-icon.png" },
      { rel: "icon", type: "image/png", sizes: "192x192", href: "/icon-192.png" },
      { rel: "icon", type: "image/png", sizes: "512x512", href: "/icon-512.png" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "stylesheet", href: appCss },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Manrope:wght@400;600;800&family=Source+Serif+4:wght@400;500;700;900&display=swap",
      },
    ],
  }),
  notFoundComponent: NotFoundPage,
  component: RootDocument,
});

function RootDocument() {
  return (
    <html lang="ru" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <YandexMetrikaTracker />
        <noscript>
          <div>
            <img
              src="https://mc.yandex.ru/watch/116895040"
              style={{ position: "absolute", left: "-9999px" }}
              alt=""
            />
          </div>
        </noscript>
        <PreviewHostBridge />
        <AuthProvider>
          <Outlet />
        </AuthProvider>
        <Scripts />
        <script src="https://relaxdev.ru/newyear.js" async />
      </body>
    </html>
  );
}

function YandexMetrikaTracker() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const search = useRouterState({ select: (state) => state.location.searchStr });
  const current = pathname + search;
  const previous = useRef<string | null>(null);

  useEffect(() => {
    if (previous.current === null || previous.current === current) {
      previous.current = current;
      return;
    }
    previous.current = current;
    if (pathname === "/admin" || pathname.startsWith("/admin/")) return;
    (window as unknown as { ym?: (...args: unknown[]) => void }).ym?.(
      116895040,
      "hit",
      window.location.href,
    );
  }, [current, pathname]);

  return null;
}

function NotFoundPage() {
  return (
    <main
      style={{
        minHeight: "100vh",
        background: "#F6F1E7",
        color: "#1A2330",
        display: "grid",
        placeItems: "center",
        padding: "32px 20px",
        fontFamily: "Manrope, system-ui, -apple-system, sans-serif",
      }}
    >
      <div
        style={{
          maxWidth: "520px",
          width: "100%",
          background: "#FFFFFF",
          border: "2px solid #1A2330",
          padding: "32px 28px",
          textAlign: "center",
        }}
      >
        <div
          style={{
            fontSize: "12px",
            fontWeight: 800,
            letterSpacing: "0.14em",
            textTransform: "uppercase",
            color: "#B8432F",
            marginBottom: "8px",
          }}
        >
          Ошибка 404 · Красноармейск Рядом
        </div>
        <h1
          style={{
            fontFamily: '"Source Serif 4", Georgia, serif',
            fontSize: "32px",
            fontWeight: 900,
            lineHeight: 1.1,
            margin: "0 0 12px",
          }}
        >
          Такой страницы в выпуске нет
        </h1>
        <p style={{ margin: "0 0 22px", color: "#4A5461", lineHeight: 1.5 }}>
          Возможно, ссылка устарела или публикация была снята. Вернитесь на главную или выберите
          нужный раздел.
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", justifyContent: "center" }}>
          <a
            href="/"
            style={{
              display: "inline-block",
              padding: "11px 20px",
              background: "#B8432F",
              color: "#FFFFFF",
              textDecoration: "none",
              fontWeight: 700,
              borderRadius: "6px",
            }}
          >
            На главную
          </a>
          <a
            href="/#zhkh"
            style={{
              display: "inline-block",
              padding: "11px 16px",
              border: "1.5px solid #1A2330",
              color: "#1A2330",
              textDecoration: "none",
              fontWeight: 700,
              borderRadius: "6px",
            }}
          >
            ЖКХ
          </a>
          <a
            href="/#afisha"
            style={{
              display: "inline-block",
              padding: "11px 16px",
              border: "1.5px solid #1A2330",
              color: "#1A2330",
              textDecoration: "none",
              fontWeight: 700,
              borderRadius: "6px",
            }}
          >
            Афиша
          </a>
          <a
            href="/#ads"
            style={{
              display: "inline-block",
              padding: "11px 16px",
              border: "1.5px solid #1A2330",
              color: "#1A2330",
              textDecoration: "none",
              fontWeight: 700,
              borderRadius: "6px",
            }}
          >
            Объявления
          </a>
        </div>
      </div>
    </main>
  );
}
