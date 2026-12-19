import {
  MCP_PROMPTS,
  MCP_PROTOCOL_VERSION,
  MCP_RESOURCES,
  MCP_SERVER_INFO,
  MCP_TOOLS,
} from "../../../mcp/server.js";
import { resolvePublicOrigin } from "../mcp.js";

export const prerender = false;

export async function GET({ request, url }) {
  const origin = resolvePublicOrigin(request, url);
  const manifest = {
    $schema: "https://modelcontextprotocol.io/schemas/mcp-discovery-2025-03-26.json",
    name: MCP_SERVER_INFO.name,
    title: MCP_SERVER_INFO.title,
    version: MCP_SERVER_INFO.version,
    protocolVersion: MCP_PROTOCOL_VERSION,
    description:
      "Open-source MakeHuman HM08 Three.js 3D character creation MCP server: 250 CC0 morph targets, 163-bone rig.default, 181 CC0 clothes & hairstyles, exact .OBJ export, and live /studio preview URLs.",
    homepage: `${origin}/`,
    studio: `${origin}/studio`,
    documentation: `${origin}/llms-full.txt`,
    repository: "https://github.com/lohanidamodar/makehuman-threejs",
    license: "MIT (code) / CC0-1.0 (3D assets)",
    transports: [
      {
        type: "streamable-http",
        url: `${origin}/mcp`,
      },
    ],
    capabilities: {
      tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
      resources: MCP_RESOURCES.map((r) => ({ uri: r.uri, name: r.name, mimeType: r.mimeType })),
      prompts: MCP_PROMPTS.map((p) => ({ name: p.name, description: p.description })),
    },
  };

  return new Response(JSON.stringify(manifest, null, 2) + "\n", {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=300",
    },
  });
}
