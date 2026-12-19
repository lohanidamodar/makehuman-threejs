import { buildLlmsTxt } from "../../mcp/server.js";
import { resolvePublicOrigin } from "./mcp.js";

export const prerender = false;

export async function GET({ request, url }) {
  const origin = resolvePublicOrigin(request, url);
  return new Response(buildLlmsTxt(origin), {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=300",
    },
  });
}
