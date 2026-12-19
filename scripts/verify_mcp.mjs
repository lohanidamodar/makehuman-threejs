#!/usr/bin/env node
/**
 * Verify all 10 MakeHuman HM08 MCP tools, 5 resources, 2 prompts, JSON-RPC 2.0 dispatch,
 * and (when dist/server/entry.mjs exists) live HTTP responses across /, /studio, /mcp,
 * /llms.txt, /llms-full.txt, /.well-known/mcp.json, /robots.txt, /sitemap.xml, and assets.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  MCP_PROMPTS,
  MCP_PROTOCOL_VERSION,
  MCP_RESOURCES,
  MCP_TOOLS,
  handleMcpPayload,
} from "../mcp/server.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

console.log("=== 1. VERIFY IN-PROCESS MCP JSON-RPC 2.0 ENGINE ===");
const origin = "https://makehuman-threejs.appwrite.network";

// Initialize
const initRes = await handleMcpPayload(
  { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: MCP_PROTOCOL_VERSION } },
  { origin }
);
assert.equal(initRes.result.protocolVersion, MCP_PROTOCOL_VERSION);
assert.equal(initRes.result.serverInfo.name, "makehuman-threejs");

// Notification returns null
const notifRes = await handleMcpPayload({ jsonrpc: "2.0", method: "notifications/initialized" }, { origin });
assert.equal(notifRes, null);

// Tools / Resources / Prompts list
const toolsList = await handleMcpPayload({ jsonrpc: "2.0", id: 2, method: "tools/list" }, { origin });
assert.equal(toolsList.result.tools.length, MCP_TOOLS.length);
assert.equal(MCP_TOOLS.length, 10);

const resList = await handleMcpPayload({ jsonrpc: "2.0", id: 3, method: "resources/list" }, { origin });
assert.equal(resList.result.resources.length, MCP_RESOURCES.length);

const promptsList = await handleMcpPayload({ jsonrpc: "2.0", id: 4, method: "prompts/list" }, { origin });
assert.equal(promptsList.result.prompts.length, MCP_PROMPTS.length);

// Exercise all 10 tools
const toolCalls = [
  ["list_presets", {}],
  ["list_morph_sliders", { pack: "face", query: "nose" }],
  ["search_wardrobe", { slot: "hair", query: "bob", limit: 15 }],
  [
    "design_character",
    {
      preset: "Slender Female",
      macro: { height: 0.56, muscle: 0.5 },
      wardrobe: {
        hair: "hair:bob01",
        top: "top:toigo_fisherman_sweater",
        bottom: "bottom:toigo_tiered_skirt",
        shoes: "shoes:shoes02",
      },
      skinTone: "Light Olive",
      pose: "Waving Hello",
    },
  ],
  ["measure_character", { preset: "Toddler / Baby" }],
  ["export_character_obj", { preset: "Athletic Male", mode: "body", scale: 0.1, summaryOnly: true }],
  ["get_rig_info", { query: "shoulder" }],
  ["get_hm08_topology", { groupName: "helper-tights" }],
  ["generate_threejs_code", { preset: "Athletic Male", includeRig: true }],
  [
    "check_wardrobe_compatibility",
    { itemIds: ["top:toigo_fisherman_sweater", "bottom:toigo_tiered_skirt", "shoes:shoes02"] },
  ],
];

for (const [toolName, args] of toolCalls) {
  const r = await handleMcpPayload(
    { jsonrpc: "2.0", id: `tool-${toolName}`, method: "tools/call", params: { name: toolName, arguments: args } },
    { origin }
  );
  assert.ok(!r.error, `JSON-RPC error on ${toolName}: ${JSON.stringify(r.error)}`);
  assert.ok(!r.result.isError, `Tool error on ${toolName}: ${JSON.stringify(r.result)}`);
  assert.ok(r.result.structuredContent, `Missing structuredContent on ${toolName}`);
  console.log(`  PASS tool: ${toolName}`);
}

// Verify specific rich outputs
const designOut = (
  await handleMcpPayload(
    {
      jsonrpc: "2.0",
      id: 99,
      method: "tools/call",
      params: { name: "design_character", arguments: { preset: "Athletic Male", pose: "Heroic Stance" } },
    },
    { origin }
  )
).result.structuredContent;
assert.ok(designOut.studioUrl.startsWith(`${origin}/studio?config=`));
assert.ok(designOut.measurements.heightCm > 180 && designOut.measurements.heightCm < 190);

// Verify all 5 resources & 2 prompts
for (const res of MCP_RESOURCES) {
  const r = await handleMcpPayload(
    { jsonrpc: "2.0", id: `res-${res.uri}`, method: "resources/read", params: { uri: res.uri } },
    { origin }
  );
  assert.ok(r.result.contents[0].text.length > 50, `Empty resource ${res.uri}`);
  console.log(`  PASS resource: ${res.uri}`);
}
for (const pr of MCP_PROMPTS) {
  const r = await handleMcpPayload(
    {
      jsonrpc: "2.0",
      id: `pr-${pr.name}`,
      method: "prompts/get",
      params: { name: pr.name, arguments: { brief: "tall warrior", useCase: "RPG" } },
    },
    { origin }
  );
  assert.ok(r.result.messages.length > 0);
  console.log(`  PASS prompt: ${pr.name}`);
}

// Live HTTP smoke test against built dist/server/entry.mjs if present
const entryPath = path.join(ROOT, "dist", "server", "entry.mjs");
if (fs.existsSync(entryPath)) {
  console.log("\n=== 2. LIVE HTTP SMOKE TEST AGAINST dist/server/entry.mjs ===");
  const port = 4391;
  const child = spawn(process.execPath, [entryPath], {
    cwd: ROOT,
    env: { ...process.env, HOST: "127.0.0.1", PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });

  const httpReq = (method, urlPath, headers = {}, body = null) =>
    new Promise((resolve, reject) => {
      const req = http.request({ host: "127.0.0.1", port, method, path: urlPath, headers, timeout: 8000 }, (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      });
      req.on("error", reject);
      if (body) req.write(body);
      req.end();
    });

  // Wait up to 8s for server to listen
  let ready = false;
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      const probe = await httpReq("GET", "/robots.txt");
      if (probe.status === 200) {
        ready = true;
        break;
      }
    } catch {
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  try {
    assert.ok(ready, "Astro SSR server failed to start on 127.0.0.1:" + port);

    const getChecks = [
      ["/", { Accept: "text/html" }, "Powered by"],
      ["/studio", { Accept: "text/html" }, "MakeHuman Three.js"],
      ["/mcp", { Accept: "text/html" }, "POST /mcp"],
      ["/mcp", { Accept: "application/json" }, "streamable-http"],
      ["/llms.txt", {}, "MakeHuman Three.js"],
      ["/llms-full.txt", {}, "Wardrobe Catalog"],
      ["/.well-known/mcp.json", {}, "streamable-http"],
      ["/robots.txt", {}, "Sitemap:"],
      ["/sitemap.xml", {}, "<urlset"],
      ["/favicon.svg", {}, "<svg"],
      ["/og-image.png", {}, null],
      ["/demo/theme.css", {}, "--appwrite"],
      ["/demo/studio.css", {}, "#studio"],
      ["/demo/hero-preview.js", {}, "createMakeHumanBaseMesh"],
      ["/demo/viewer.js", {}, "MakeHumanRig"],
      ["/vendor/three/three.module.min.js", {}, null],
      ["/vendor/three/three.core.min.js", {}, null],
      ["/vendor/three/addons/controls/OrbitControls.js", {}, "OrbitControls"],
      ["/data/target-packs/manifest.json", {}, "macro.mhtp"],
      ["/data/wardrobe/catalog.json", {}, ".webp"],
    ];

    for (const [p, hdrs, expectSubstr] of getChecks) {
      const r = await httpReq("GET", p, hdrs);
      assert.equal(r.status, 200, `Expected 200 for GET ${p}, got ${r.status}`);
      assert.ok(r.body.length > 0, `Empty body for GET ${p}`);
      if (expectSubstr) {
        assert.ok(
          r.body.toString("utf8").includes(expectSubstr),
          `Expected "${expectSubstr}" in GET ${p}`
        );
      }
      console.log(`  200 OK GET ${p.padEnd(46)} (${r.body.length.toLocaleString()} bytes)`);
    }

    // Verify Link agent-discovery header on /
    const homeResp = await httpReq("GET", "/", { Accept: "text/html" });
    assert.ok((homeResp.headers.link || "").includes('rel="mcp-server"'), "Missing MCP Link header on /");

    // Verify live POST /mcp JSON-RPC call!
    const rpcBody = JSON.stringify({
      jsonrpc: "2.0",
      id: 42,
      method: "tools/call",
      params: { name: "design_character", arguments: { preset: "Athletic Male", pose: "Waving Hello" } },
    });
    const mcpPost = await httpReq(
      "POST",
      "/mcp",
      { "Content-Type": "application/json", Accept: "application/json", "Content-Length": Buffer.byteLength(rpcBody) },
      rpcBody
    );
    assert.equal(mcpPost.status, 200, `POST /mcp returned ${mcpPost.status}: ${mcpPost.body.toString()}`);
    assert.equal(mcpPost.headers["access-control-allow-origin"], "*");
    const parsed = JSON.parse(mcpPost.body.toString("utf8"));
    assert.equal(parsed.id, 42);
    assert.ok(parsed.result.structuredContent.studioUrl.includes(`/studio?config=`));
    console.log(
      `  200 OK POST /mcp design_character -> ${parsed.result.structuredContent.measurements.heightCm} cm + live /studio URL`
    );

    // Verify OPTIONS CORS preflight
    const optRes = await httpReq("OPTIONS", "/mcp");
    assert.equal(optRes.status, 204);
    assert.equal(optRes.headers["access-control-allow-origin"], "*");
    console.log("  204 OK OPTIONS /mcp CORS preflight");
  } finally {
    child.kill();
  }
}

console.log("\nALL MCP & ROUTE VERIFICATION CHECKS PASSED 100%!");
