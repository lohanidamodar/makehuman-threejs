import crypto from "node:crypto";
import {
  MCP_INSTRUCTIONS,
  MCP_PROMPTS,
  MCP_PROTOCOL_VERSION,
  MCP_RESOURCES,
  MCP_SERVER_INFO,
  MCP_TOOLS,
  handleMcpPayload,
} from "../../mcp/server.js";

export const prerender = false;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version, Authorization",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, MCP-Protocol-Version",
};

export function resolvePublicOrigin(request, url) {
  if (process.env.PUBLIC_SITE_URL) {
    return process.env.PUBLIC_SITE_URL.replace(/\/$/, "");
  }
  const fwdHost = request.headers.get("x-forwarded-host");
  const fwdProto = request.headers.get("x-forwarded-proto") || "https";
  if (fwdHost) {
    return `${fwdProto}://${fwdHost.split(",")[0].trim()}`;
  }
  return url.origin;
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function DELETE() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST({ request, url }) {
  const origin = resolvePublicOrigin(request, url);
  let body;
  try {
    body = await request.json();
  } catch {
    return new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error: expected valid JSON-RPC 2.0 body" },
      }),
      {
        status: 400,
        headers: {
          ...CORS_HEADERS,
          "Content-Type": "application/json; charset=utf-8",
          "MCP-Protocol-Version": MCP_PROTOCOL_VERSION,
        },
      }
    );
  }

  const sessionId = request.headers.get("mcp-session-id") || crypto.randomUUID();
  const response = await handleMcpPayload(body, { origin, sessionId });

  if (response === null) {
    return new Response(null, {
      status: 202,
      headers: {
        ...CORS_HEADERS,
        "Mcp-Session-Id": sessionId,
        "MCP-Protocol-Version": MCP_PROTOCOL_VERSION,
      },
    });
  }

  return new Response(JSON.stringify(response), {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
      "Mcp-Session-Id": sessionId,
      "MCP-Protocol-Version": MCP_PROTOCOL_VERSION,
      "Cache-Control": "no-store",
    },
  });
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderMcpExplorerHtml(origin) {
  const endpoint = `${origin}/mcp`;
  const clientConfig = JSON.stringify(
    {
      mcpServers: {
        "makehuman-threejs": {
          url: endpoint,
        },
      },
    },
    null,
    2
  );
  const stdioConfig = JSON.stringify(
    {
      mcpServers: {
        "makehuman-threejs": {
          command: "node",
          args: ["mcp/stdio.js"],
        },
      },
    },
    null,
    2
  );
  const curlExample = `curl -X POST ${endpoint} \\
  -H "Content-Type: application/json" \\
  -H "Accept: application/json" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"design_character","arguments":{"preset":"Athletic Male","wardrobe":{"hair":"hair:short01","outfit":"outfit:male_casualsuit01","shoes":"shoes:shoes02"},"pose":"Waving Hello"}}}'`;

  const jsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "WebAPI",
    name: "MakeHuman Three.js MCP Server",
    description:
      "Streamable HTTP Model Context Protocol (MCP) server for AI agents to design, measure, dress, rig, and export CC0 MakeHuman HM08 3D human characters in Three.js.",
    url: endpoint,
    documentation: `${origin}/llms-full.txt`,
    provider: {
      "@type": "Organization",
      name: "MakeHuman Three.js Open Source",
      url: origin,
    },
    termsOfService: "https://github.com/lohanidamodar/makehuman-threejs/blob/main/LICENSE",
  });

  const toolsRows = MCP_TOOLS.map(
    (t) => `
      <div class="tool-card">
        <div class="tool-head">
          <code>${escapeHtml(t.name)}</code>
          <span class="badge-ro">read-only</span>
        </div>
        <p>${escapeHtml(t.description)}</p>
      </div>`
  ).join("");

  const resourcesRows = MCP_RESOURCES.map(
    (r) => `
      <div class="tool-card">
        <div class="tool-head">
          <code>${escapeHtml(r.uri)}</code>
          <span class="badge-ro">${escapeHtml(r.mimeType)}</span>
        </div>
        <p>${escapeHtml(r.description)}</p>
      </div>`
  ).join("");

  const samplePayloads = {
    design_character: {
      preset: "Slender Female",
      macro: { height: 0.58, muscle: 0.52 },
      wardrobe: {
        hair: "hair:toigo_curled_under_bob_with_bangs",
        top: "top:toigo_fisherman_sweater",
        bottom: "bottom:toigo_tiered_skirt",
        shoes: "shoes:shoes02",
      },
      pose: "Waving Hello",
    },
    search_wardrobe: { slot: "hair", query: "bob", limit: 12 },
    list_presets: {},
    list_morph_sliders: { pack: "face", query: "nose" },
    measure_character: { preset: "Heavyweight Lifter" },
    get_rig_info: { query: "shoulder" },
    get_hm08_topology: { groupName: "helper-tights" },
    export_character_obj: { preset: "Athletic Male", mode: "body", scale: 0.1, summaryOnly: true },
    generate_threejs_code: {
      preset: "Athletic Male",
      wardrobe: { hair: "hair:short01", outfit: "outfit:male_casualsuit01", shoes: "shoes:shoes02" },
      pose: "Relaxed Standing",
    },
    check_wardrobe_compatibility: {
      itemIds: ["top:toigo_fisherman_sweater", "bottom:toigo_tiered_skirt", "shoes:shoes02"],
    },
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>MCP Server (/mcp) — MakeHuman Three.js AI Agent Tools</title>
  <meta name="description" content="Connect AI agents (Claude, Antigravity, Cursor, Gemini CLI, VS Code) to MakeHuman Three.js over Streamable HTTP MCP (/mcp) with 10 live 3D character design, morph, rig, and wardrobe tools." />
  <link rel="canonical" href="${escapeHtml(endpoint)}" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="MakeHuman Three.js MCP Server (/mcp)" />
  <meta property="og:description" content="10 live Streamable HTTP MCP tools for AI agents to design, measure, dress, pose, and export CC0 MakeHuman HM08 3D humans." />
  <meta property="og:url" content="${escapeHtml(endpoint)}" />
  <meta property="og:image" content="${escapeHtml(origin)}/og-image.png" />
  <meta name="twitter:card" content="summary_large_image" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <script type="application/ld+json">${jsonLd}</script>
  <style>
    :root {
      --bg: #070b13; --surface: rgba(15, 23, 42, 0.78); --border: rgba(148, 163, 184, 0.16);
      --text: #e8eef8; --muted: #93a4bd; --accent: #38bdf8; --green: #34d399; --appwrite: #fd366e;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0; background: radial-gradient(circle at 70% 10%, #162440 0%, #080d18 50%, #05080f 100%);
      color: var(--text); font-family: Inter, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      line-height: 1.55;
    }
    a { color: var(--accent); text-decoration: none; }
    a:hover { text-decoration: underline; }
    header {
      position: sticky; top: 0; z-index: 20; backdrop-filter: blur(14px);
      background: rgba(7, 11, 19, 0.82); border-bottom: 1px solid var(--border);
    }
    .nav-inner {
      max-width: 1120px; margin: 0 auto; padding: 14px 20px;
      display: flex; align-items: center; justify-content: space-between; gap: 16px;
    }
    .brand { display: flex; align-items: center; gap: 9px; font-weight: 700; color: #fff; text-decoration: none; }
    .brand-mark {
      width: 26px; height: 26px; border-radius: 7px; background: linear-gradient(135deg,#38bdf8,#2563eb);
      display: inline-flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 800; color: #fff;
    }
    nav { display: flex; align-items: center; gap: 18px; font-size: 13.5px; }
    nav a { color: var(--muted); font-weight: 500; }
    nav a:hover, nav a.active { color: #fff; text-decoration: none; }
    .btn {
      display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 8px;
      border: 1px solid var(--border); background: rgba(30, 41, 59, 0.85); color: #fff;
      font-size: 13px; font-weight: 600; cursor: pointer; text-decoration: none;
    }
    .btn.primary { background: linear-gradient(135deg,#0284c7,#2563eb); border-color: rgba(56,189,248,0.45); }
    .btn:hover { filter: brightness(1.08); text-decoration: none; }
    main { max-width: 1120px; margin: 0 auto; padding: 40px 20px 72px; }
    .eyebrow {
      display: inline-flex; align-items: center; gap: 8px; padding: 4px 11px; border-radius: 999px;
      font-size: 12px; font-weight: 600; color: var(--green);
      background: rgba(52, 211, 153, 0.12); border: 1px solid rgba(52, 211, 153, 0.3);
    }
    h1 { font-size: clamp(28px, 4vw, 42px); margin: 14px 0 10px; letter-spacing: -0.025em; }
    .lead { color: var(--muted); font-size: 16px; max-width: 760px; margin: 0 0 24px; }
    .endpoint-box {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px;
      padding: 14px 16px; border-radius: 12px; background: var(--surface); border: 1px solid rgba(56,189,248,0.35);
      margin-bottom: 28px;
    }
    .endpoint-url { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 14px; color: #fff; word-break: break-all; }
    .method-pill {
      padding: 3px 8px; border-radius: 6px; font-size: 11px; font-weight: 700;
      background: rgba(56, 189, 248, 0.16); color: var(--accent); margin-right: 8px;
    }
    .grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 18px; margin-bottom: 34px; }
    .panel {
      background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 18px;
    }
    h2 { font-size: 19px; margin: 0 0 12px; letter-spacing: -0.015em; }
    pre {
      margin: 0; padding: 13px; border-radius: 9px; background: rgba(5, 8, 15, 0.85);
      border: 1px solid var(--border); overflow-x: auto; font-size: 12px; line-height: 1.5; color: #dbeafe;
    }
    .tool-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(290px, 1fr)); gap: 12px; margin-bottom: 34px; }
    .tool-card {
      background: var(--surface); border: 1px solid var(--border); border-radius: 11px; padding: 14px;
    }
    .tool-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
    .tool-head code { color: var(--accent); font-weight: 700; font-size: 13px; }
    .badge-ro {
      font-size: 10px; padding: 2px 7px; border-radius: 999px; color: var(--muted);
      border: 1px solid var(--border); background: rgba(15,23,42,0.7);
    }
    .tool-card p { margin: 0; font-size: 12.5px; color: var(--muted); }
    .playground { margin-bottom: 36px; }
    .pg-controls { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 12px; align-items: center; }
    select, textarea {
      background: rgba(5, 8, 15, 0.9); color: var(--text); border: 1px solid var(--border);
      border-radius: 8px; padding: 8px 10px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12.5px;
    }
    textarea { width: 100%; min-height: 115px; resize: vertical; margin-bottom: 10px; }
    .pg-output { max-height: 360px; overflow: auto; }
    .studio-link-banner {
      display: none; margin: 10px 0; padding: 10px 14px; border-radius: 9px;
      background: rgba(52, 211, 153, 0.12); border: 1px solid rgba(52, 211, 153, 0.35);
      align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
    }
    footer {
      border-top: 1px solid var(--border); padding: 24px 20px; text-align: center;
      color: var(--muted); font-size: 13px;
    }
    .appwrite-pill {
      display: inline-flex; align-items: center; gap: 6px; padding: 5px 11px; border-radius: 999px;
      background: rgba(253, 54, 110, 0.1); border: 1px solid rgba(253, 54, 110, 0.32);
      color: #ffdbe6; font-weight: 600; font-size: 12px; margin-left: 8px;
    }
  </style>
</head>
<body>
  <header>
    <div class="nav-inner">
      <a class="brand" href="/"><span class="brand-mark">MH</span><span>MakeHuman Three.js</span></a>
      <nav>
        <a href="/">Home</a>
        <a href="/studio">3D Studio</a>
        <a href="/mcp" class="active">MCP Server</a>
        <a href="/llms.txt">llms.txt</a>
        <a href="https://github.com/lohanidamodar/makehuman-threejs" target="_blank" rel="noopener">GitHub</a>
        <a class="btn primary" href="/studio">Launch Studio</a>
      </nav>
    </div>
  </header>

  <main>
    <span class="eyebrow">● Streamable HTTP MCP · Protocol ${escapeHtml(MCP_PROTOCOL_VERSION)}</span>
    <h1>MakeHuman HM08 MCP Server</h1>
    <p class="lead">
      Connect AI agents directly to MakeHuman's CC0 HM08 topology, 250 morph targets, 163-bone <code>rig.default</code> skeleton,
      and 181 CC0 clothes &amp; hairstyles. Every tool executes against the real Three.js &amp; HM08 math engine and returns
      live <code>/studio?config=...</code> 3D preview links.
    </p>

    <div class="endpoint-box">
      <div>
        <span class="method-pill">POST / GET</span>
        <span class="endpoint-url" id="mcpUrlText">${escapeHtml(endpoint)}</span>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn primary" id="btnCopyUrl">Copy Endpoint URL</button>
        <a class="btn" href="/.well-known/mcp.json">mcp.json</a>
        <a class="btn" href="/llms-full.txt">llms-full.txt</a>
      </div>
    </div>

    <div class="grid-2">
      <div class="panel">
        <h2>Remote Streamable HTTP Config (Antigravity, Cursor, Claude, VS Code)</h2>
        <pre><code>${escapeHtml(clientConfig)}</code></pre>
      </div>
      <div class="panel">
        <h2>Local Stdio CLI Config (Offline / Local Repo)</h2>
        <pre><code>${escapeHtml(stdioConfig)}</code></pre>
      </div>
    </div>

    <div class="panel playground">
      <h2>Live <code>POST /mcp</code> Tool Playground</h2>
      <div class="pg-controls">
        <select id="toolSelect" aria-label="Select MCP tool">
          ${MCP_TOOLS.map((t) => `<option value="${escapeHtml(t.name)}">${escapeHtml(t.name)}</option>`).join("")}
        </select>
        <button class="btn primary" id="btnRunTool">Run Live POST /mcp</button>
        <span id="runStatus" style="color:var(--muted);font-size:12px"></span>
      </div>
      <textarea id="toolArgs" aria-label="Tool JSON arguments"></textarea>
      <div id="studioBanner" class="studio-link-banner">
        <span>Generated live 3D character preview ready:</span>
        <a id="studioBannerLink" class="btn primary" href="/studio" target="_blank">Open Character in /studio →</a>
      </div>
      <pre class="pg-output"><code id="toolOutput">// Click "Run Live POST /mcp" to invoke this server live via JSON-RPC 2.0</code></pre>
    </div>

    <h2>Available MCP Tools (${MCP_TOOLS.length})</h2>
    <div class="tool-grid">${toolsRows}</div>

    <h2>MCP Resources (${MCP_RESOURCES.length}) &amp; Prompts (${MCP_PROMPTS.length})</h2>
    <div class="tool-grid">${resourcesRows}</div>

    <div class="panel">
      <h2>Direct cURL Example</h2>
      <pre><code>${escapeHtml(curlExample)}</code></pre>
    </div>
  </main>

  <footer>
    <span>
      MIT Code · 3D Assets by the
      <a href="https://www.makehumancommunity.org/" target="_blank" rel="noopener">MakeHuman Project</a>
      (CC0 1.0) · Built with Antigravity &amp; Gemini Neon
    </span>
    <a class="appwrite-pill" href="https://appwrite.io" target="_blank" rel="noopener">Powered by <strong>Appwrite</strong></a>
  </footer>

  <script>
    const SAMPLES = ${JSON.stringify(samplePayloads)};
    const toolSelect = document.getElementById("toolSelect");
    const toolArgs = document.getElementById("toolArgs");
    const toolOutput = document.getElementById("toolOutput");
    const runStatus = document.getElementById("runStatus");
    const studioBanner = document.getElementById("studioBanner");
    const studioBannerLink = document.getElementById("studioBannerLink");

    function loadSample() {
      const name = toolSelect.value;
      toolArgs.value = JSON.stringify(SAMPLES[name] || {}, null, 2);
      studioBanner.style.display = "none";
    }
    toolSelect.value = "design_character";
    loadSample();
    toolSelect.addEventListener("change", loadSample);

    document.getElementById("btnCopyUrl").addEventListener("click", async (e) => {
      await navigator.clipboard.writeText(document.getElementById("mcpUrlText").textContent);
      e.target.textContent = "Copied!";
      setTimeout(() => (e.target.textContent = "Copy Endpoint URL"), 1600);
    });

    document.getElementById("btnRunTool").addEventListener("click", async () => {
      let args = {};
      try {
        args = JSON.parse(toolArgs.value || "{}");
      } catch (err) {
        toolOutput.textContent = "Invalid JSON arguments: " + err.message;
        return;
      }
      runStatus.textContent = "Calling POST /mcp ...";
      studioBanner.style.display = "none";
      const t0 = performance.now();
      try {
        const res = await fetch("/mcp", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: Date.now(),
            method: "tools/call",
            params: { name: toolSelect.value, arguments: args },
          }),
        });
        const data = await res.json();
        const ms = (performance.now() - t0).toFixed(1);
        runStatus.textContent = "HTTP " + res.status + " · " + ms + " ms";
        toolOutput.textContent = JSON.stringify(data, null, 2);
        const sUrl = data?.result?.structuredContent?.studioUrl;
        if (sUrl) {
          studioBannerLink.href = sUrl;
          studioBanner.style.display = "flex";
        }
      } catch (err) {
        runStatus.textContent = "Request failed";
        toolOutput.textContent = String(err);
      }
    });
  </script>
</body>
</html>`;
}

export async function GET({ request, url }) {
  const origin = resolvePublicOrigin(request, url);
  const accept = (request.headers.get("accept") || "").toLowerCase();

  if (accept.includes("text/html") && !accept.includes("application/json")) {
    return new Response(renderMcpExplorerHtml(origin), {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        "Content-Type": "text/html; charset=utf-8",
        Link: `<${origin}/mcp>; rel="mcp-server", <${origin}/llms.txt>; rel="describedby"`,
      },
    });
  }

  return new Response(
    JSON.stringify(
      {
        serverInfo: MCP_SERVER_INFO,
        protocolVersion: MCP_PROTOCOL_VERSION,
        transport: "streamable-http",
        endpoint: `${origin}/mcp`,
        instructions: MCP_INSTRUCTIONS,
        capabilities: {
          tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
          resources: MCP_RESOURCES.map((r) => ({ uri: r.uri, name: r.name, mimeType: r.mimeType })),
          prompts: MCP_PROMPTS.map((p) => ({ name: p.name, description: p.description })),
        },
        discovery: {
          wellKnown: `${origin}/.well-known/mcp.json`,
          llmsTxt: `${origin}/llms.txt`,
          llmsFullTxt: `${origin}/llms-full.txt`,
          studio: `${origin}/studio`,
        },
      },
      null,
      2
    ),
    {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        "Content-Type": "application/json; charset=utf-8",
        "MCP-Protocol-Version": MCP_PROTOCOL_VERSION,
      },
    }
  );
}
