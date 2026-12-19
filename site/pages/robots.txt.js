import { resolvePublicOrigin } from "./mcp.js";

export const prerender = false;

export async function GET({ request, url }) {
  const origin = resolvePublicOrigin(request, url);
  const body = [
    "# MakeHuman Three.js — Open-Source 3D Human Studio & MCP Server",
    "# Search engines and AI agents are welcome!",
    "User-agent: *",
    "Allow: /",
    "",
    `Sitemap: ${origin}/sitemap.xml`,
    `# AI Agent Discovery: ${origin}/llms.txt`,
    `# MCP Endpoint: ${origin}/mcp`,
    `# MCP Manifest: ${origin}/.well-known/mcp.json`,
    "",
  ].join("\n");

  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
