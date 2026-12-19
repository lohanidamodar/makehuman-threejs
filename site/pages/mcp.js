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
  <meta name="description" content="Connect AI agents (Antigravity, Claude Desktop, Cursor, Gemini CLI, VS Code) to MakeHuman Three.js over Streamable HTTP MCP (/mcp) with 10 live 3D character design, morph, rig, and wardrobe tools." />
  <link rel="canonical" href="${escapeHtml(endpoint)}" />
  <meta name="theme-color" content="#09090b" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="MakeHuman Three.js MCP Server (/mcp)" />
  <meta property="og:description" content="10 live Streamable HTTP MCP tools for AI agents to design, measure, dress, pose, and export CC0 MakeHuman HM08 3D humans." />
  <meta property="og:url" content="${escapeHtml(endpoint)}" />
  <meta property="og:image" content="${escapeHtml(origin)}/og-image.png" />
  <meta name="twitter:card" content="summary_large_image" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <link rel="stylesheet" href="/demo/theme.css" />
  <script type="application/ld+json">${jsonLd}</script>
  <style>
    body {
      background:
        radial-gradient(ellipse 60% 40% at 80% 0%, rgba(45, 212, 191, 0.08), transparent 60%),
        radial-gradient(ellipse 50% 40% at 10% 10%, rgba(255, 107, 74, 0.06), transparent 60%),
        var(--bg);
    }
    main { max-width: 1180px; margin: 0 auto; padding: 44px 24px 72px; }
    .hero-top { margin-bottom: 26px; }
    .status-tag {
      display: inline-flex; align-items: center; gap: 7px; padding: 4px 11px; border-radius: 999px;
      font-family: var(--font-mono); font-size: 11px; font-weight: 500;
      color: var(--teal); background: rgba(45, 212, 191, 0.09); border: 1px solid rgba(45, 212, 191, 0.3);
    }
    .status-tag .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--teal); box-shadow: 0 0 8px var(--teal); }
    h1 {
      font-family: var(--font-display); font-size: clamp(30px, 4.2vw, 44px);
      letter-spacing: -0.035em; margin: 14px 0 10px; color: #ffffff;
    }
    .lead { color: var(--muted); font-size: 15.5px; max-width: 760px; margin: 0; line-height: 1.65; }
    .lead code { font-family: var(--font-mono); font-size: 13px; color: var(--ivory); background: rgba(255,255,255,0.06); padding: 1px 6px; border-radius: 5px; }

    .endpoint-bar {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px;
      padding: 13px 16px; border-radius: var(--radius-lg); background: var(--surface);
      border: 1px solid var(--border-hi); margin: 24px 0 28px; box-shadow: var(--shadow-float);
    }
    .endpoint-left { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; min-width: 0; }
    .verb-pill {
      font-family: var(--font-mono); font-size: 10.5px; font-weight: 600; padding: 4px 8px;
      border-radius: 6px; background: var(--ivory); color: var(--ivory-ink);
    }
    .endpoint-url { font-family: var(--font-mono); font-size: 13.5px; color: #ffffff; word-break: break-all; }

    /* Config Tabs Frame */
    .frame {
      border-radius: var(--radius-lg); border: 1px solid var(--border);
      background: var(--surface); overflow: hidden; margin-bottom: 32px;
    }
    .frame-head {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px;
      padding: 10px 14px; border-bottom: 1px solid var(--border); background: rgba(9, 9, 11, 0.72);
    }
    .cfg-tabs { display: inline-flex; gap: 4px; flex-wrap: wrap; }
    .cfg-tab {
      border: 1px solid transparent; background: transparent; color: var(--muted);
      padding: 6px 11px; border-radius: 7px; font-size: 12px; font-weight: 600; cursor: pointer;
    }
    .cfg-tab:hover { color: #ffffff; }
    .cfg-tab.active { background: rgba(255, 255, 255, 0.08); border-color: var(--border); color: #ffffff; }
    .frame-body { padding: 16px; }
    .cfg-pane { display: none; }
    .cfg-pane.active { display: block; }
    pre {
      margin: 0; padding: 14px; border-radius: 10px; background: #070709;
      border: 1px solid var(--border); overflow-x: auto;
      font-family: var(--font-mono); font-size: 12px; line-height: 1.58; color: #e4e4ec;
    }

    /* Split-Pane Live Workbench */
    .sec-title {
      font-family: var(--font-display); font-size: 21px; letter-spacing: -0.025em;
      margin: 0 0 14px; color: #ffffff;
    }
    .workbench {
      display: grid; grid-template-columns: minmax(0, 0.92fr) minmax(0, 1.08fr);
      gap: 16px; margin-bottom: 40px;
    }
    .wb-panel {
      background: var(--surface); border: 1px solid var(--border);
      border-radius: var(--radius-lg); padding: 16px; display: flex; flex-direction: column;
    }
    .wb-tool-list {
      display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 12px;
    }
    .wb-tool-btn {
      font-family: var(--font-mono); font-size: 11px; padding: 5px 8px; border-radius: 6px;
      border: 1px solid var(--border); background: rgba(255, 255, 255, 0.03);
      color: var(--text-soft); cursor: pointer;
    }
    .wb-tool-btn:hover { color: #ffffff; border-color: var(--border-hi); }
    .wb-tool-btn.active { background: var(--ivory); color: var(--ivory-ink); border-color: var(--ivory); font-weight: 600; }
    .wb-label { font-family: var(--font-mono); font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.07em; color: var(--muted); margin-bottom: 6px; }
    textarea {
      width: 100%; min-height: 175px; flex: 1; resize: vertical; margin-bottom: 12px;
      background: #070709; color: var(--text); border: 1px solid var(--border);
      border-radius: 10px; padding: 12px; font-family: var(--font-mono); font-size: 12px; line-height: 1.55;
      outline: none;
    }
    textarea:focus { border-color: var(--border-accent); }
    .wb-out-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
    .latency-pill {
      font-family: var(--font-mono); font-size: 11px; color: var(--teal);
      padding: 3px 8px; border-radius: 999px; background: rgba(45,212,191,0.09); border: 1px solid rgba(45,212,191,0.28);
    }
    .wb-output { flex: 1; max-height: 360px; overflow: auto; }
    .studio-banner {
      display: none; margin-bottom: 10px; padding: 10px 13px; border-radius: 10px;
      background: rgba(45, 212, 191, 0.09); border: 1px solid rgba(45, 212, 191, 0.34);
      align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; font-size: 12.5px;
    }

    /* Reference Grid */
    .tool-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 12px; margin-bottom: 36px; }
    .tool-card {
      background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 15px;
    }
    .tool-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 7px; }
    .tool-head code { font-family: var(--font-mono); color: #ffffff; font-weight: 600; font-size: 12.5px; }
    .badge-ro {
      font-family: var(--font-mono); font-size: 10px; padding: 2px 7px; border-radius: 999px;
      color: var(--muted); border: 1px solid var(--border); background: rgba(255,255,255,0.03);
    }
    .tool-card p { margin: 0; font-size: 12.5px; color: var(--muted); line-height: 1.55; }

    @media (max-width: 900px) {
      .workbench { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <header class="site-header">
    <div class="site-header-inner">
      <a class="mh-brand" href="/"><span class="mh-mark">MH</span><span>MakeHuman Three.js</span></a>
      <nav class="site-nav" aria-label="Primary Navigation">
        <a href="/">Home</a>
        <a href="/studio">3D Studio</a>
        <a href="/mcp" class="active">/mcp Server</a>
        <a href="/llms.txt">llms.txt</a>
        <a href="https://github.com/lohanidamodar/makehuman-threejs" target="_blank" rel="noopener noreferrer">GitHub</a>
      </nav>
      <div class="site-actions">
        <a class="btn sm primary" href="/studio">Open Studio</a>
      </div>
    </div>
  </header>

  <main>
    <div class="hero-top">
      <span class="status-tag"><span class="dot"></span>Streamable HTTP MCP · Protocol ${escapeHtml(MCP_PROTOCOL_VERSION)}</span>
      <h1>MakeHuman HM08 MCP Console</h1>
      <p class="lead">
        Connect AI agents directly to MakeHuman's CC0 <code>hm08</code> topology, 250 morph targets, 163-bone
        <code>rig.default</code> skeleton, and 181 CC0 wardrobe assets. Every tool executes real HM08 math on the server and
        returns live <code>/studio?config=...</code> 3D character links.
      </p>
    </div>

    <div class="endpoint-bar">
      <div class="endpoint-left">
        <span class="verb-pill">POST / GET / DELETE</span>
        <span class="endpoint-url" id="mcpUrlText">${escapeHtml(endpoint)}</span>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn sm primary" id="btnCopyUrl">Copy Endpoint</button>
        <a class="btn sm" href="/.well-known/mcp.json">mcp.json</a>
        <a class="btn sm" href="/llms-full.txt">llms-full.txt</a>
      </div>
    </div>

    <div class="frame">
      <div class="frame-head">
        <div class="cfg-tabs">
          <button class="cfg-tab active" data-cfg="http">Streamable HTTP (Antigravity / Cursor / Claude / VS Code)</button>
          <button class="cfg-tab" data-cfg="stdio">Local Stdio CLI</button>
          <button class="cfg-tab" data-cfg="curl">cURL</button>
        </div>
        <button class="btn sm" id="btnCopyCfg">Copy Snippet</button>
      </div>
      <div class="frame-body">
        <div class="cfg-pane active" data-cfg-pane="http"><pre><code>${escapeHtml(clientConfig)}</code></pre></div>
        <div class="cfg-pane" data-cfg-pane="stdio"><pre><code>${escapeHtml(stdioConfig)}</code></pre></div>
        <div class="cfg-pane" data-cfg-pane="curl"><pre><code>${escapeHtml(curlExample)}</code></pre></div>
      </div>
    </div>

    <h2 class="sec-title">Live <code>POST /mcp</code> Tool Workbench</h2>
    <div class="workbench">
      <div class="wb-panel">
        <span class="wb-label">1. Choose MCP Tool</span>
        <div class="wb-tool-list" id="wbToolList">
          ${MCP_TOOLS.map((t) => `<button class="wb-tool-btn${t.name === "design_character" ? " active" : ""}" data-tool="${escapeHtml(t.name)}">${escapeHtml(t.name)}</button>`).join("")}
        </div>
        <span class="wb-label">2. JSON Arguments</span>
        <textarea id="toolArgs" aria-label="Tool JSON arguments"></textarea>
        <button class="btn primary" id="btnRunTool">Execute Live POST /mcp →</button>
      </div>

      <div class="wb-panel">
        <div class="wb-out-head">
          <span class="wb-label" style="margin:0">JSON-RPC 2.0 Response</span>
          <span id="runStatus" class="latency-pill">Ready</span>
        </div>
        <div id="studioBanner" class="studio-banner">
          <span>Live 3D character generated:</span>
          <a id="studioBannerLink" class="btn sm primary" href="/studio" target="_blank">Open in /studio →</a>
        </div>
        <pre class="wb-output"><code id="toolOutput">// Click "Execute Live POST /mcp" to invoke this server live</code></pre>
      </div>
    </div>

    <h2 class="sec-title">Tools Reference (${MCP_TOOLS.length})</h2>
    <div class="tool-grid">${toolsRows}</div>

    <h2 class="sec-title">Resources (${MCP_RESOURCES.length}) &amp; Prompts (${MCP_PROMPTS.length})</h2>
    <div class="tool-grid">${resourcesRows}</div>
  </main>

  <footer class="site-footer">
    <div class="site-footer-inner">
      <div>
        MIT Code · 3D Assets by the
        <a href="https://www.makehumancommunity.org/" target="_blank" rel="noopener noreferrer" style="color:#d4d4dc">MakeHuman Project</a>
        (CC0 1.0) · Built with <strong style="color:#d4d4dc">Google Antigravity</strong> &amp; <strong style="color:#d4d4dc">Gemini Neon</strong>
      </div>
      <div class="site-footer-links">
        <a href="/">Home</a>
        <a href="/studio">Studio</a>
        <a href="/llms.txt">llms.txt</a>
        <a class="appwrite-badge" href="https://appwrite.io" target="_blank" rel="noopener noreferrer">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M12 2.5C6.75 2.5 2.5 6.75 2.5 12S6.75 21.5 12 21.5h9.5v-4.2H12a5.3 5.3 0 1 1 5.3-5.3c0 1.15-.37 2.22-1 3.09h4.6A9.45 9.45 0 0 0 21.5 12c0-5.25-4.25-9.5-9.5-9.5Z" fill="#FD366E"/>
          </svg>
          <span>Powered by <strong>Appwrite</strong></span>
        </a>
      </div>
    </div>
  </footer>

  <script>
    const SAMPLES = ${JSON.stringify(samplePayloads)};
    let activeTool = "design_character";
    const toolArgs = document.getElementById("toolArgs");
    const toolOutput = document.getElementById("toolOutput");
    const runStatus = document.getElementById("runStatus");
    const studioBanner = document.getElementById("studioBanner");
    const studioBannerLink = document.getElementById("studioBannerLink");

    function selectTool(name) {
      activeTool = name;
      document.querySelectorAll(".wb-tool-btn").forEach((b) => b.classList.toggle("active", b.dataset.tool === name));
      toolArgs.value = JSON.stringify(SAMPLES[name] || {}, null, 2);
      studioBanner.style.display = "none";
    }
    selectTool("design_character");
    document.querySelectorAll(".wb-tool-btn").forEach((b) => {
      b.addEventListener("click", () => selectTool(b.dataset.tool));
    });

    document.querySelectorAll(".cfg-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        const k = tab.dataset.cfg;
        document.querySelectorAll(".cfg-tab").forEach((t) => t.classList.toggle("active", t === tab));
        document.querySelectorAll(".cfg-pane").forEach((p) => p.classList.toggle("active", p.dataset.cfgPane === k));
      });
    });

    document.getElementById("btnCopyUrl").addEventListener("click", async (e) => {
      await navigator.clipboard.writeText(document.getElementById("mcpUrlText").textContent);
      e.target.textContent = "Copied!";
      setTimeout(() => (e.target.textContent = "Copy Endpoint"), 1500);
    });

    document.getElementById("btnCopyCfg").addEventListener("click", async (e) => {
      const code = document.querySelector(".cfg-pane.active code");
      if (code) await navigator.clipboard.writeText(code.textContent);
      e.target.textContent = "Copied!";
      setTimeout(() => (e.target.textContent = "Copy Snippet"), 1500);
    });

    document.getElementById("btnRunTool").addEventListener("click", async () => {
      let args = {};
      try {
        args = JSON.parse(toolArgs.value || "{}");
      } catch (err) {
        toolOutput.textContent = "Invalid JSON arguments: " + err.message;
        return;
      }
      runStatus.textContent = "Executing...";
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
            params: { name: activeTool, arguments: args },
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
        runStatus.textContent = "Error";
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
