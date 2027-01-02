import { createFileRoute } from "@tanstack/react-router";
import { archiveHref } from "@/lib/archive/query";
import { sharedStore } from "@/lib/archive/store";
import { SITE_URL } from "@/lib/seo";

const STATIC_PATHS: Array<{ path: string; changefreq: string; priority: string }> = [
  { path: "/", changefreq: "hourly", priority: "1.0" },
  { path: "/zhkh", changefreq: "hourly", priority: "0.9" },
  { path: "/transport", changefreq: "daily", priority: "0.8" },
  { path: "/afisha", changefreq: "daily", priority: "0.8" },
  { path: "/ads", changefreq: "daily", priority: "0.8" },
  { path: "/directory", changefreq: "weekly", priority: "0.7" },
  { path: "/about", changefreq: "monthly", priority: "0.5" },
  { path: "/terms", changefreq: "monthly", priority: "0.3" },
  { path: "/privacy", changefreq: "monthly", priority: "0.3" },
];

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async () => {
        const urls: string[] = [];
        for (const item of STATIC_PATHS) {
          urls.push(
            `<url><loc>${xmlEscape(`${SITE_URL}${item.path}`)}</loc><changefreq>${item.changefreq}</changefreq><priority>${item.priority}</priority></url>`,
          );
        }

        try {
          const store = sharedStore();
          if (store) {
            const rows = await store.publicRows(400);
            for (const row of rows) {
              const title = row.rewritten_title?.trim() || row.title;
              const loc = `${SITE_URL}${archiveHref(row.id, title)}`;
              const dt = row.published_at ?? row.first_seen;
              const lastmod =
                dt instanceof Date
                  ? dt.toISOString()
                  : typeof dt === "string" && dt
                    ? new Date(dt).toISOString()
                    : null;
              urls.push(
                `<url><loc>${xmlEscape(loc)}</loc>${lastmod ? `<lastmod>${xmlEscape(lastmod)}</lastmod>` : ""}<changefreq>weekly</changefreq><priority>0.6</priority></url>`,
              );
            }
          }
        } catch {
          // Если база временно недоступна, отдаём хотя бы основные разделы.
        }

        const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
        return new Response(xml, {
          status: 200,
          headers: {
            "content-type": "application/xml; charset=utf-8",
            "cache-control": "public, max-age=900",
          },
        });
      },
    },
  },
});
