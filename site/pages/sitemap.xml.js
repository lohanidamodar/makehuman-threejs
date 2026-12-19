import { resolvePublicOrigin } from "./mcp.js";

export const prerender = false;

export async function GET({ request, url }) {
  const origin = resolvePublicOrigin(request, url);
  const lastmod = new Date().toISOString().slice(0, 10);
  const routes = [
    { path: "/", priority: "1.0", changefreq: "weekly" },
    { path: "/studio", priority: "0.95", changefreq: "weekly" },
    { path: "/mcp", priority: "0.9", changefreq: "weekly" },
    { path: "/llms.txt", priority: "0.7", changefreq: "weekly" },
    { path: "/llms-full.txt", priority: "0.6", changefreq: "weekly" },
    { path: "/.well-known/mcp.json", priority: "0.6", changefreq: "weekly" },
  ];

  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    routes
      .map(
        (r) =>
          `  <url>\n` +
          `    <loc>${origin}${r.path}</loc>\n` +
          `    <lastmod>${lastmod}</lastmod>\n` +
          `    <changefreq>${r.changefreq}</changefreq>\n` +
          `    <priority>${r.priority}</priority>\n` +
          `  </url>`
      )
      .join("\n") +
    `\n</urlset>\n`;

  return new Response(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
