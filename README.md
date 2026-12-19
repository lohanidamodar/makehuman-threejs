# MakeHuman Three.js (`makehuman-threejs`)

[![Powered by Appwrite](https://img.shields.io/badge/Powered%20by-Appwrite-FD366E?logo=appwrite&logoColor=white)](https://appwrite.io)
[![Built with Antigravity & Gemini Neon](https://img.shields.io/badge/Built%20with-Antigravity%20%26%20Gemini%20Neon-4285F4?logo=google&logoColor=white)](https://antigravity.google)
[![MCP Streamable HTTP](https://img.shields.io/badge/MCP-Streamable%20HTTP%20%2Fmcp-34d399)](./mcp/server.js)
[![Three.js](https://img.shields.io/badge/Three.js-0.175-000000?logo=threedotjs&logoColor=white)](https://threejs.org)
[![Code License: MIT](https://img.shields.io/badge/Code-MIT-38bdf8.svg)](./LICENSE)
[![Assets License: CC0 1.0](https://img.shields.io/badge/Assets-CC0%201.0-34d399.svg)](./data/makehuman-hm08/LICENSE.ASSETS.md)

Open-source, browser-native **MakeHuman HM08** character generator, interactive 3D WebGL Studio (`/studio`), and live **Model Context Protocol (MCP) Server** (`/mcp`) built in pure **Three.js** and **Astro SSR** — featuring bit-exact HM08 quad topology reconstruction, 250 real-time CC0 morph targets, full 163-bone `rig.default` posing, and 181 CC0 clothes & hairstyles.

> **Upstream Credit:** All `hm08` base mesh geometry, morph targets, `rig.default` weights, and `.mhclo` clothes/hairstyles come from the **[MakeHuman Project](https://www.makehumancommunity.org/)** and **[MPFB2](https://github.com/makehumancommunity/mpfb2)** community (CC0 1.0 Universal). This repository is an independent open-source Three.js port and web studio built in gratitude to the MakeHuman community.

---

## Routes & Architecture

| Route | Purpose |
| --- | --- |
| `/` | SEO-optimized landing page with JSON-LD (`SoftwareApplication` + `FAQPage`), Open Graph card, 1-click preset links, and quickstart docs |
| `/studio` | Interactive 6-tab WebGL Three.js Character Studio (supports `/studio?preset=...` & `/studio?config=<base64url>` live URL hydration!) |
| `/mcp` | **Hosted Streamable HTTP MCP Server** (`POST /mcp` JSON-RPC 2.0 `2025-03-26`) + interactive live Tool Playground when visited in a browser |
| `/.well-known/mcp.json` | Standard MCP server discovery manifest |
| `/llms.txt` & `/llms-full.txt` | Machine-readable AI agent documentation (`llmstxt.org`) |
| `/robots.txt` & `/sitemap.xml` | Dynamic SEO crawler & sitemap routes |

---

## Connect AI Agents via MCP (`/mcp`)

### Remote Streamable HTTP (Antigravity, Cursor, Claude Desktop, VS Code, Gemini CLI)

```json
{
  "mcpServers": {
    "makehuman-threejs": {
      "url": "https://<your-appwrite-domain>/mcp"
    }
  }
}
```

### Local Stdio CLI (Offline / Local Repo)

```json
{
  "mcpServers": {
    "makehuman-threejs": {
      "command": "node",
      "args": ["mcp/stdio.js"]
    }
  }
}
```

### 10 Live MCP Tools (`mcp/server.js`)

| Tool | What It Does |
| --- | --- |
| `list_presets` | Lists all 9 MakeHuman character presets (with evaluated height/head ratio) & 7 `rig.default` pose presets |
| `list_morph_sliders` | Lists all 9 Macro + 69 Fine morph sliders with exact IDs, ranges, packs, and UI groups |
| `search_wardrobe` | Searches all **181 CC0 1.0** `.mhclo` clothes, hairstyles, dresses, shoes, hats, glasses, gloves, jewelry, socks & beards |
| `design_character` | Evaluates real morphs + anthropometric metrics, validates wardrobe/pose, and returns a clickable live `/studio?config=...` 3D preview URL |
| `measure_character` | Computes exact anthropometric measurements, bounding box, and grounded 3D `rig.default` joint coordinates |
| `export_character_obj` | Exports bit-exact HM08 Wavefront `.obj` quad geometry (`body` or `full`, decimeters or meters) |
| `get_rig_info` | Inspects the 163-bone `rig.default` skeleton hierarchy, parent links, pose presets, and 17 pose sliders |
| `get_hm08_topology` | Returns HM08 topological invariants, helper vertex ranges, and any of the 144 named vertex groups |
| `generate_threejs_code` | Generates ready-to-run Three.js ES module code tailored to any character & wardrobe config |
| `check_wardrobe_compatibility` | Validates slot conflicts, authored vs auto-synthesized `delete_verts`, `z_depth`, and waist/sock layering |

Plus **5 MCP Resources** (`makehuman://catalog/wardrobe`, `makehuman://catalog/sliders`, `makehuman://catalog/presets`, `makehuman://docs/llms`, `makehuman://docs/topology`) and **2 MCP Prompts** (`create_character_from_brief`, `generate_threejs_integration`).

---

## Hosting on Appwrite Sites (Astro SSR)

One single **[Appwrite Sites](https://appwrite.io/products/sites)** deployment serves `/`, `/studio`, `/mcp`, `/llms.txt`, `/.well-known/mcp.json`, and all self-hosted Three.js + WebP wardrobe assets:

1. Connect `lohanidamodar/makehuman-threejs` in **Appwrite Console → Sites → Create Site**.
2. Select **Astro** framework with **Server side rendering (`SSR`)**:
   - **Install command:** `npm install`
   - **Build command:** `npm run build`
   - **Output directory:** `dist`
3. *(Optional)* Set environment variable `PUBLIC_SITE_URL=https://<your-custom-domain>` so canonical SEO URLs, `/sitemap.xml`, `/llms.txt`, and `design_character` Studio links always use your canonical domain.

---

## Local Development & Verification

```bash
npm install

# Start live dev server (/, /studio, /mcp, /llms.txt) on http://127.0.0.1:8080
npm run dev

# Build production Appwrite SSR bundle into dist/ and run it locally
npm run build
npm start

# Run full verification suite (HM08 bit-exact parity, 250 morphs, 181 wardrobe items & live /mcp HTTP tests)
npm run verify
```

---

## JavaScript Library API (Three.js)

```js
import * as THREE from "three";
import {
  createMakeHumanBaseMesh,
  generateHM08Topology,
  MakeHumanMorphEngine,
  MakeHumanRig,
  MAKEHUMAN_PRESETS,
  createDefaultPoseState,
  loadWardrobeItemFromURL,
  resolveWardrobeLayering,
} from "makehuman-threejs";

const hm08 = generateHM08Topology();
const bundle = createMakeHumanBaseMesh({ mode: "anatomy", scale: 0.1, centerToGround: true });
scene.add(bundle.group);

const manifest = await (await fetch("/data/target-packs/manifest.json")).json();
const morphEngine = new MakeHumanMorphEngine(hm08, manifest);
await morphEngine.loadPacksFromURL("/data/target-packs", ["macro", "face", "torso", "limbs"]);
morphEngine.applyToBundle(bundle, MAKEHUMAN_PRESETS["Athletic Male"]);

const rigMeta = await (await fetch("/data/target-packs/rig-default.json")).json();
const rigBin = new Uint8Array(await (await fetch("/data/target-packs/rig-default.mhsk")).arrayBuffer());
const rig = new MakeHumanRig(hm08, rigMeta, rigBin);
rig.attachSkinningToHM08Geometry(bundle.geometry);
const skinnedBody = new THREE.SkinnedMesh(bundle.geometry, bundle.mesh.material);
bundle.group.remove(bundle.mesh);
bundle.group.add(rig.rootBone, skinnedBody);
rig.bindSkinnedMesh(skinnedBody);
rig.updateBindPoseFromPositions(bundle.topology.currentBasePositions, 0.1, bundle.topology.yOffset);

const pose = createDefaultPoseState();
pose.preset = "Relaxed Standing";
rig.applyPose(pose);

const catalog = await (await fetch("/data/wardrobe/catalog.json")).json();
const suitMeta = catalog.items.find((i) => i.id === "outfit:male_casualsuit01");
const suit = await loadWardrobeItemFromURL("/data/wardrobe", suitMeta);
suit.createMesh(rig);
suit.refit(bundle.topology.currentBasePositions, 0.1, bundle.topology.yOffset);
bundle.group.add(suit.mesh);
resolveWardrobeLayering(bundle.geometry, [suit], { neutralBasePositions: hm08.positions });
```

---

## Project Structure

```text
├── astro.config.mjs            # Astro SSR (@astrojs/node standalone) config for Appwrite Sites
├── site/pages/
│   ├── index.astro             # / — SEO landing page (JSON-LD, OG, FAQ, presets, MCP docs)
│   ├── studio.astro            # /studio — Interactive 6-tab Three.js 3D Character Studio
│   ├── mcp.js                  # /mcp — Streamable HTTP MCP Server + live Tool Playground
│   ├── llms.txt.js             # /llms.txt — Agent discovery guide
│   ├── llms-full.txt.js        # /llms-full.txt — Full machine-readable catalog & API reference
│   ├── .well-known/mcp.json.js # /.well-known/mcp.json — MCP discovery manifest
│   ├── robots.txt.js           # /robots.txt
│   └── sitemap.xml.js          # /sitemap.xml
├── mcp/
│   ├── server.js               # Framework-agnostic MCP JSON-RPC 2.0 engine (10 tools, 5 resources, 2 prompts)
│   └── stdio.js                # Local stdio MCP CLI entrypoint
├── src/                        # Pure, zero-framework MakeHuman HM08 Three.js ES module library
├── demo/                       # Studio UI stylesheet (studio.css) & WebGL controller (viewer.js)
├── public/                     # Static brand assets (favicon.svg, og-image.png)
├── data/                       # Compiled morph packs (2.1 MB) & 181 WebP-optimized CC0 wardrobe items
├── scripts/                    # Asset download/compile/optimize pipelines, dist bundler & test suites
└── docs/                       # HM08 reverse-engineering report
```

---

## Credits & Licensing

- **MakeHuman Project & Community (3D Assets — CC0 1.0 Universal):** Deep gratitude to the **[MakeHuman Project](https://www.makehumancommunity.org/)** ([makehumancommunity/makehuman](https://github.com/makehumancommunity/makehuman)) and **[MPFB2](https://github.com/makehumancommunity/mpfb2)** contributors who created and released the `hm08` base mesh, 250 morph targets, `rig.default` 163-bone skeleton & weights, and all 181 `.mhclo` wardrobe & hairstyle assets under **CC0 1.0 Universal** (see [LICENSE.ASSETS.md](./data/makehuman-hm08/LICENSE.ASSETS.md)).
- **Source Code:** Licensed under the [MIT License](./LICENSE).
- **Hosting:** Powered by [Appwrite](https://appwrite.io).
- **Built with:** Google Antigravity and Gemini Neon.
