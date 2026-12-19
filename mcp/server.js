/**
 * MakeHuman Three.js — Model Context Protocol (MCP) Server Engine (Protocol 2025-03-26)
 *
 * Framework-agnostic JSON-RPC 2.0 MCP engine running the real MakeHuman HM08 topology,
 * 250-target morph evaluator, 163-bone rig.default skeleton, and 181-item CC0 wardrobe catalog.
 *
 * Used identically by:
 *  - Streamable HTTP route `/mcp` (Astro SSR on Appwrite Sites)
 *  - Local stdio CLI (`mcp/stdio.js`) for Claude Desktop, Cursor, Antigravity, Gemini CLI & VS Code
 *  - Optional standalone Appwrite Function (`functions/mcp/src/main.js`)
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";

import {
  HM08_CONFIG,
  HM08_META,
  HM08_VERTEX_GROUP_NAMES,
  MAKEHUMAN_POSE_PRESETS,
  MAKEHUMAN_PRESETS,
  MakeHumanMorphEngine,
  MakeHumanRig,
  MakeHumanWardrobeItem,
  ageSliderToYears,
  createDefaultMorphState,
  createDefaultPoseState,
  createMakeHumanGeometry,
  generateHM08Topology,
  getEffectiveDeleteVerts,
  getVertexGroupIndices,
  parseGarmentOBJ,
  parseMHCLO,
} from "../src/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const MCP_PROTOCOL_VERSION = "2025-03-26";
export const MCP_SERVER_INFO = Object.freeze({
  name: "makehuman-threejs",
  title: "MakeHuman Three.js HM08 MCP Server",
  version: "1.1.0",
});

export const MCP_INSTRUCTIONS =
  "Use these tools to design, measure, rig, dress, and export CC0 MakeHuman HM08 3D characters in Three.js. " +
  "Typical workflow: (1) call list_presets, list_morph_sliders, or search_wardrobe to discover valid IDs; " +
  "(2) call design_character to evaluate real anthropometric measurements and obtain a 1-click live 3D /studio preview URL; " +
  "(3) optionally call export_character_obj or generate_threejs_code to retrieve exact HM08 quad geometry or Three.js integration code.";

const SKIN_TONE_PRESETS = Object.freeze({
  porcelain: 0xf1d2c1,
  "fair warm": 0xe4bfa8,
  "light olive": 0xd8ad8e,
  "medium tan": 0xc28f6c,
  "warm brown": 0x996545,
  "deep brown": 0x6b432c,
  ebony: 0x452b1d,
  "marble clay": 0xd4d9e2,
});

const POSE_SLIDER_DEFS = Object.freeze([
  { id: "headYaw", label: "Head Turn (L/R)", min: -1.1, max: 1.1, unit: "rad" },
  { id: "headPitch", label: "Head Nod (Up/Down)", min: -0.75, max: 0.75, unit: "rad" },
  { id: "headTilt", label: "Head Tilt", min: -0.6, max: 0.6, unit: "rad" },
  { id: "jawOpen", label: "Jaw Open", min: 0, max: 0.55, unit: "rad" },
  { id: "spineBend", label: "Torso Forward / Back", min: -0.6, max: 0.85, unit: "rad" },
  { id: "spineTwist", label: "Torso Twist", min: -0.85, max: 0.85, unit: "rad" },
  { id: "spineLean", label: "Torso Side Lean", min: -0.6, max: 0.6, unit: "rad" },
  { id: "armRaiseL", label: "Left Arm Raise", min: -0.65, max: 2.2, unit: "rad" },
  { id: "armRaiseR", label: "Right Arm Raise", min: -0.65, max: 2.2, unit: "rad" },
  { id: "armSwingL", label: "Left Arm Forward / Back", min: -1.2, max: 1.8, unit: "rad" },
  { id: "armSwingR", label: "Right Arm Forward / Back", min: -1.2, max: 1.8, unit: "rad" },
  { id: "elbowBendL", label: "Left Elbow Bend", min: 0, max: 2.2, unit: "rad" },
  { id: "elbowBendR", label: "Right Elbow Bend", min: 0, max: 2.2, unit: "rad" },
  { id: "legSwingL", label: "Left Leg Forward / Back", min: -0.8, max: 1.6, unit: "rad" },
  { id: "legSwingR", label: "Right Leg Forward / Back", min: -0.8, max: 1.6, unit: "rad" },
  { id: "kneeBendL", label: "Left Knee Bend", min: 0, max: 2.2, unit: "rad" },
  { id: "kneeBendR", label: "Right Knee Bend", min: 0, max: 2.2, unit: "rad" },
]);

const MACRO_SLIDER_DEFS = Object.freeze([
  { id: "gender", label: "Gender", min: 0, max: 1, default: 0.5, description: "0 = Female, 0.5 = Neutral, 1 = Male" },
  { id: "age", label: "Age", min: 0, max: 1, default: 0.5, description: "0 = Baby (~1 yr), 0.25 = Child (~7 yrs), 0.5 = Young Adult (~25 yrs), 1 = Elderly (~90 yrs)" },
  { id: "muscle", label: "Muscularity", min: 0, max: 1, default: 0.5, description: "0 = Min muscle, 0.5 = Average, 1 = Max athletic muscularity" },
  { id: "weight", label: "Weight", min: 0, max: 1, default: 0.5, description: "0 = Slender, 0.5 = Average, 1 = Heavy" },
  { id: "height", label: "Height", min: 0, max: 1, default: 0.5, description: "0 = Short, 0.5 = Average (~166 cm), 1 = Very tall" },
  { id: "proportions", label: "Proportions", min: 0, max: 1, default: 0.5, description: "0 = Uncommon, 0.5 = Average, 1 = Ideal heroic proportions" },
  { id: "african", label: "Ethnicity: African", min: 0, max: 1, default: 0.3333, description: "Linked ethnicity weight (normalized so african + asian + caucasian = 1)" },
  { id: "asian", label: "Ethnicity: Asian", min: 0, max: 1, default: 0.3333, description: "Linked ethnicity weight (normalized so african + asian + caucasian = 1)" },
  { id: "caucasian", label: "Ethnicity: Caucasian", min: 0, max: 1, default: 0.3333, description: "Linked ethnicity weight (normalized so african + asian + caucasian = 1)" },
]);

/**
 * Resolve the directory containing data/target-packs and data/wardrobe across dev, dist/server, and Appwrite runtimes.
 */
export function resolveDataRoot() {
  const candidates = [
    path.resolve(__dirname, "..", "data"),
    path.resolve(process.cwd(), "data"),
    path.resolve(process.cwd(), "dist", "client", "data"),
    path.resolve(__dirname, "..", "dist", "client", "data"),
    path.resolve(__dirname, "..", "..", "client", "data"),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "target-packs", "manifest.json"))) {
      return dir;
    }
  }
  throw new Error(`Could not locate MakeHuman data/target-packs/manifest.json (checked: ${candidates.join(", ")})`);
}

function resolveDocsPath(filename) {
  const candidates = [
    path.resolve(__dirname, "..", "docs", filename),
    path.resolve(process.cwd(), "docs", filename),
  ];
  for (const fp of candidates) {
    if (fs.existsSync(fp)) return fp;
  }
  return null;
}

let _ctx = null;

export function getEngineContext() {
  if (_ctx) return _ctx;

  const dataRoot = resolveDataRoot();
  const packsDir = path.join(dataRoot, "target-packs");
  const wardrobeDir = path.join(dataRoot, "wardrobe");

  const hm08 = generateHM08Topology();
  const manifest = JSON.parse(fs.readFileSync(path.join(packsDir, "manifest.json"), "utf8"));
  const morphEngine = new MakeHumanMorphEngine(hm08, manifest);
  for (const [packKey, info] of Object.entries(manifest.packs)) {
    const bytes = new Uint8Array(fs.readFileSync(path.join(packsDir, info.file)));
    morphEngine.addPackBytes(packKey, bytes);
  }

  const rigMeta = JSON.parse(fs.readFileSync(path.join(packsDir, "rig-default.json"), "utf8"));
  const rigBytes = new Uint8Array(fs.readFileSync(path.join(packsDir, "rig-default.mhsk")));
  const rig = new MakeHumanRig(hm08, rigMeta, rigBytes);

  const catalogRaw = JSON.parse(fs.readFileSync(path.join(wardrobeDir, "catalog.json"), "utf8"));
  const wardrobeItems = catalogRaw.items.filter((it) => it.slot !== "eyes");
  const wardrobeById = new Map(wardrobeItems.map((it) => [it.id, it]));
  const sliderById = new Map(manifest.sliders.map((s) => [s.id, s]));
  const bodyGeom = createMakeHumanGeometry(hm08, { mode: "anatomy", scale: 0.1, centerToGround: true });

  _ctx = {
    dataRoot,
    packsDir,
    wardrobeDir,
    hm08,
    manifest,
    morphEngine,
    rigMeta,
    rig,
    wardrobeItems,
    wardrobeById,
    sliderById,
    bodyGeom,
    mhcloCache: new Map(),
  };
  return _ctx;
}

export function encodeStudioConfig(config) {
  const json = JSON.stringify(config);
  return Buffer.from(json, "utf8").toString("base64url");
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function normalizeColorHex(input) {
  if (!input) return undefined;
  const s = String(input).trim().toLowerCase();
  if (SKIN_TONE_PRESETS[s] !== undefined) {
    return "#" + SKIN_TONE_PRESETS[s].toString(16).padStart(6, "0");
  }
  if (/^#?[0-9a-f]{6}$/i.test(s)) {
    return s.startsWith("#") ? s : `#${s}`;
  }
  return undefined;
}

function resolveMorphState(args = {}, ctx) {
  const warnings = [];
  const state = createDefaultMorphState();

  if (args.preset) {
    const presetKey = Object.keys(MAKEHUMAN_PRESETS).find(
      (k) => k.toLowerCase() === String(args.preset).trim().toLowerCase()
    );
    if (presetKey) {
      const p = MAKEHUMAN_PRESETS[presetKey];
      state.macroEnabled = p.macroEnabled;
      state.macro = { ...p.macro };
      state.fine = { ...(p.fine || {}) };
    } else {
      warnings.push(
        `Unknown preset "${args.preset}". Available presets: ${Object.keys(MAKEHUMAN_PRESETS).join(", ")}`
      );
    }
  }

  if (typeof args.macroEnabled === "boolean") {
    state.macroEnabled = args.macroEnabled;
  }

  if (args.macro && typeof args.macro === "object") {
    state.macroEnabled = true;
    for (const [k, rawVal] of Object.entries(args.macro)) {
      if (!(k in state.macro)) {
        warnings.push(`Unknown macro slider "${k}" ignored.`);
        continue;
      }
      const v = Number(rawVal);
      if (Number.isFinite(v)) state.macro[k] = clamp(v, 0, 1);
    }
    // Normalize linked ethnicity weights to sum = 1.0
    const ethSum = state.macro.african + state.macro.asian + state.macro.caucasian;
    if (ethSum > 1e-5) {
      state.macro.african = Number((state.macro.african / ethSum).toFixed(4));
      state.macro.asian = Number((state.macro.asian / ethSum).toFixed(4));
      state.macro.caucasian = Number((state.macro.caucasian / ethSum).toFixed(4));
    } else {
      state.macro.african = 0.3333;
      state.macro.asian = 0.3333;
      state.macro.caucasian = 0.3334;
    }
  }

  if (args.fine && typeof args.fine === "object") {
    for (const [id, rawVal] of Object.entries(args.fine)) {
      const def = ctx.sliderById.get(id);
      if (!def) {
        warnings.push(`Unknown fine slider "${id}" ignored (call list_morph_sliders for exact IDs).`);
        continue;
      }
      const v = Number(rawVal);
      if (!Number.isFinite(v)) continue;
      state.fine[id] = Number(clamp(v, def.bipolar ? -1 : 0, 1).toFixed(3));
    }
  }

  return { state, warnings };
}

function resolveWardrobeSelection(rawWardrobe, ctx) {
  const wardrobe = {};
  const warnings = [];
  if (!rawWardrobe || typeof rawWardrobe !== "object") {
    return { wardrobe, warnings };
  }

  for (const [slotOrKey, itemId] of Object.entries(rawWardrobe)) {
    if (!itemId) continue;
    const meta = ctx.wardrobeById.get(itemId);
    if (!meta) {
      // Try fuzzy match by name or suffix
      const low = String(itemId).toLowerCase();
      const suggestion = ctx.wardrobeItems.find(
        (it) => it.id.toLowerCase().endsWith(":" + low) || it.name.toLowerCase() === low
      );
      if (suggestion) {
        wardrobe[suggestion.slot] = suggestion.id;
      } else {
        warnings.push(`Unknown wardrobe item "${itemId}" for slot "${slotOrKey}" (use search_wardrobe to find exact IDs).`);
      }
      continue;
    }
    wardrobe[meta.slot] = meta.id;
  }

  // Enforce clean mutual exclusion (outfit vs dress vs top/bottom)
  if (wardrobe.outfit && wardrobe.dress) {
    warnings.push(`Slot conflict: both outfit (${wardrobe.outfit}) and dress (${wardrobe.dress}) supplied; kept outfit.`);
    delete wardrobe.dress;
  }
  if ((wardrobe.outfit || wardrobe.dress) && (wardrobe.top || wardrobe.bottom)) {
    warnings.push(`Slot conflict: full ${wardrobe.outfit ? "outfit" : "dress"} cannot combine with separate top/bottom; kept separate top/bottom only if outfit/dress omitted.`);
    delete wardrobe.top;
    delete wardrobe.bottom;
  }

  return { wardrobe, warnings };
}

function resolvePoseConfig(rawPose) {
  const pose = createDefaultPoseState();
  const warnings = [];
  if (!rawPose) return { pose, warnings };

  if (typeof rawPose === "string") {
    const k = Object.keys(MAKEHUMAN_POSE_PRESETS).find(
      (p) => p.toLowerCase() === rawPose.trim().toLowerCase()
    );
    if (k) pose.preset = k;
    else warnings.push(`Unknown pose preset "${rawPose}". Available: ${Object.keys(MAKEHUMAN_POSE_PRESETS).join(", ")}`);
    return { pose, warnings };
  }

  if (typeof rawPose === "object") {
    if (rawPose.preset) {
      const k = Object.keys(MAKEHUMAN_POSE_PRESETS).find(
        (p) => p.toLowerCase() === String(rawPose.preset).trim().toLowerCase()
      );
      if (k) pose.preset = k;
      else warnings.push(`Unknown pose preset "${rawPose.preset}".`);
    }
    if (typeof rawPose.breathing === "boolean") pose.breathing = rawPose.breathing;
    if (rawPose.sliders && typeof rawPose.sliders === "object") {
      for (const def of POSE_SLIDER_DEFS) {
        if (rawPose.sliders[def.id] !== undefined) {
          const v = Number(rawPose.sliders[def.id]);
          if (Number.isFinite(v)) pose.sliders[def.id] = Number(clamp(v, def.min, def.max).toFixed(3));
        }
      }
    }
  }
  return { pose, warnings };
}

function roundMetrics(m) {
  return {
    heightCm: Number(m.heightCm.toFixed(1)),
    heightImperial: m.heightImperial,
    headHeightCm: Number(m.headHeightCm.toFixed(1)),
    headRatio: Number(m.headRatio.toFixed(2)),
    torsoWidthCm: Number(m.torsoWidthCm.toFixed(1)),
    armSpanCm: Number(m.armSpanCm.toFixed(1)),
    footLengthCm: Number(m.footLengthCm.toFixed(1)),
    activeTargets: m.activeTargets,
  };
}

function buildLlmsTxt(origin = "https://makehuman-threejs.appwrite.network") {
  const ctx = getEngineContext();
  const slotCounts = {};
  for (const it of ctx.wardrobeItems) slotCounts[it.slot] = (slotCounts[it.slot] || 0) + 1;
  const slotSummary = Object.entries(slotCounts)
    .sort((a, b) => b[1] - a[1])
    .map(([s, c]) => `${c} ${s}`)
    .join(", ");

  return [
    "# MakeHuman Three.js (`makehuman-threejs`)",
    "",
    "> Open-source browser-native MakeHuman HM08 3D human character generator in Three.js with bit-exact quad topology (19,158 verts / 18,486 quads), 250 CC0 morph targets, 163-bone `rig.default` SkinnedMesh posing, 181 CC0 `.mhclo` clothes & hairstyles, and a live Streamable HTTP MCP server for AI agents. Powered by Appwrite.",
    "",
    "## Live Endpoints",
    `- Home / Overview: ${origin}/`,
    `- Interactive 3D Character Studio: ${origin}/studio`,
    `- Deep-link Studio with JSON config: ${origin}/studio?config=<base64url-json>`,
    `- Deep-link Studio with Preset: ${origin}/studio?preset=Athletic%20Male`,
    `- MCP Server (Streamable HTTP JSON-RPC 2.0): ${origin}/mcp`,
    `- MCP Discovery Manifest: ${origin}/.well-known/mcp.json`,
    `- Full Agent Reference: ${origin}/llms-full.txt`,
    "",
    "## MCP Server Connection (Streamable HTTP)",
    "```json",
    JSON.stringify(
      {
        mcpServers: {
          "makehuman-threejs": {
            url: `${origin}/mcp`,
          },
        },
      },
      null,
      2
    ),
    "```",
    "",
    "## Available MCP Tools (10)",
    ...MCP_TOOLS.map((t) => `- \`${t.name}\`: ${t.description}`),
    "",
    "## Asset & Licensing Summary",
    `- Base Mesh: MakeHuman HM08 (CC0 1.0) — 13,380 watertight body vertices (13,378 quads) / 19,158 full vertices (18,486 quads), 0.0000 dm parity`,
    `- Morph Targets: 250 CC0 targets (9 Macro sliders + 69 Fine sliders across Face, Torso, Limbs)`,
    `- Skeleton: 163-bone MakeHuman \`rig.default\` (CC0 1.0) with morph-aware rebinding & 7 pose presets`,
    `- Wardrobe: ${ctx.wardrobeItems.length} CC0 1.0 assets (${slotSummary})`,
    `- Source Code License: MIT | 3D Assets License: CC0 1.0 Universal`,
    `- Upstream 3D Assets Credit: MakeHuman Project (https://www.makehumancommunity.org/) & MPFB2 (https://github.com/makehumancommunity/mpfb2)`,
    `- Source Repository: https://github.com/lohanidamodar/makehuman-threejs`,
    "",
  ].join("\n");
}

function buildLlmsFullTxt(origin = "https://makehuman-threejs.appwrite.network") {
  const ctx = getEngineContext();
  const lines = [
    buildLlmsTxt(origin),
    "## Built-in Character Presets",
    ...Object.keys(MAKEHUMAN_PRESETS).map((k) => `- \`${k}\``),
    "",
    "## Built-in rig.default Pose Presets",
    ...Object.keys(MAKEHUMAN_POSE_PRESETS).map((k) => `- \`${k}\``),
    "",
    "## Macro Sliders (0..1)",
    ...MACRO_SLIDER_DEFS.map((s) => `- \`${s.id}\`: ${s.description}`),
    "",
    "## Fine Morph Sliders (69)",
    ...ctx.manifest.sliders.map(
      (s) => `- \`${s.id}\` [${s.pack}/${s.uiGroup}] (${s.bipolar ? "-1..1" : "0..1"}): ${s.label}`
    ),
    "",
    `## Wardrobe Catalog (${ctx.wardrobeItems.length} CC0 Items)`,
    ...ctx.wardrobeItems.map((it) => `- \`${it.id}\` [${it.slot}]: ${it.name}`),
    "",
  ];
  return lines.join("\n");
}

export { buildLlmsTxt, buildLlmsFullTxt };

// ---------------------------------------------------------------------------
// MCP Tools Definitions (10 Tools)
// ---------------------------------------------------------------------------
export const MCP_TOOLS = [
  {
    name: "list_presets",
    description:
      "List all 9 MakeHuman character presets (with evaluated height & head ratio) and all 7 rig.default pose presets.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "list_morph_sliders",
    description:
      "List MakeHuman HM08 macro sliders (9) and fine sculpting sliders (69) with exact IDs, ranges, groups, and descriptions.",
    inputSchema: {
      type: "object",
      properties: {
        pack: {
          type: "string",
          enum: ["all", "macro", "face", "torso", "limbs"],
          description: "Filter sliders by pack (default: all).",
        },
        query: {
          type: "string",
          description: "Optional case-insensitive substring search across slider ID, label, or UI group.",
        },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "search_wardrobe",
    description:
      "Search the 181 bundled CC0 1.0 MakeHuman & MPFB2 .mhclo clothes, hairstyles, dresses, shoes, hats, glasses, gloves, jewelry, socks, and beards.",
    inputSchema: {
      type: "object",
      properties: {
        slot: {
          type: "string",
          enum: [
            "all",
            "hair",
            "outfit",
            "dress",
            "top",
            "bottom",
            "shoes",
            "socks",
            "eyebrows",
            "facial_hair",
            "hat",
            "glasses",
            "gloves",
            "jewelry",
          ],
          description: "Filter by wardrobe slot (default: all).",
        },
        query: {
          type: "string",
          description: "Optional keyword search (e.g. 'bob', 'suit', 'boots', 'dress', 'viking').",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 200,
          description: "Maximum items to return (default: 40).",
        },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "design_character",
    description:
      "Compose and evaluate a complete MakeHuman HM08 character (macro + fine morphs, skin tone, hair tint, CC0 wardrobe items, and rig.default pose). Returns real anthropometric measurements, validated JSON config, and a live 1-click /studio?config=... 3D preview URL.",
    inputSchema: {
      type: "object",
      properties: {
        preset: {
          type: "string",
          description: "Optional starting preset name (e.g. 'Athletic Male', 'Slender Female', 'Elderly Woman (~78 yrs)', 'Toddler / Baby').",
        },
        macro: {
          type: "object",
          description: "Macro slider overrides (all 0..1): gender, age, muscle, weight, height, proportions, african, asian, caucasian.",
          properties: {
            gender: { type: "number", minimum: 0, maximum: 1 },
            age: { type: "number", minimum: 0, maximum: 1 },
            muscle: { type: "number", minimum: 0, maximum: 1 },
            weight: { type: "number", minimum: 0, maximum: 1 },
            height: { type: "number", minimum: 0, maximum: 1 },
            proportions: { type: "number", minimum: 0, maximum: 1 },
            african: { type: "number", minimum: 0, maximum: 1 },
            asian: { type: "number", minimum: 0, maximum: 1 },
            caucasian: { type: "number", minimum: 0, maximum: 1 },
          },
          additionalProperties: false,
        },
        fine: {
          type: "object",
          description: "Fine morph slider overrides keyed by exact slider ID from list_morph_sliders (values -1..1 or 0..1).",
          additionalProperties: { type: "number" },
        },
        wardrobe: {
          type: "object",
          description: "Map of slot -> item ID from search_wardrobe (e.g. { hair: 'hair:long01', dress: 'dress:blackdress', shoes: 'shoes:shoes02' }).",
          additionalProperties: { type: "string" },
        },
        skinTone: {
          type: "string",
          description: "Optional hex color (e.g. '#c28f6c') or preset name (Porcelain, Fair Warm, Light Olive, Medium Tan, Warm Brown, Deep Brown, Ebony, Marble Clay).",
        },
        hairTint: {
          type: "string",
          description: "Optional hair/beard tint hex color (default '#ffffff' for original texture color).",
        },
        pose: {
          description: "Pose preset name string (e.g. 'Waving Hello', 'Relaxed Standing') or object { preset, breathing, sliders }.",
          oneOf: [
            { type: "string" },
            {
              type: "object",
              properties: {
                preset: { type: "string" },
                breathing: { type: "boolean" },
                sliders: { type: "object", additionalProperties: { type: "number" } },
              },
            },
          ],
        },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "measure_character",
    description:
      "Evaluate exact physical anthropometric measurements (cm & imperial), bounding box, head ratio, anatomical landmarks, and major rig.default joint world positions for any MakeHuman HM08 morph state.",
    inputSchema: {
      type: "object",
      properties: {
        preset: { type: "string" },
        macro: { type: "object", additionalProperties: { type: "number" } },
        fine: { type: "object", additionalProperties: { type: "number" } },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "export_character_obj",
    description:
      "Generate a Wavefront .OBJ mesh with bit-exact MakeHuman HM08 quad topology for any morphed character. Set summaryOnly=true to inspect stats/header without streaming 1.7 MB of raw OBJ text.",
    inputSchema: {
      type: "object",
      properties: {
        preset: { type: "string" },
        macro: { type: "object", additionalProperties: { type: "number" } },
        fine: { type: "object", additionalProperties: { type: "number" } },
        mode: {
          type: "string",
          enum: ["body", "full"],
          description: "'body' (13,380v / 13,378q watertight) or 'full' (19,158v / 18,486q including eyes, teeth, helpers & 125 joints). Default: 'body'.",
        },
        scale: {
          type: "number",
          description: "Coordinate scale multiplier: 1.0 = native MakeHuman decimeters (default), 0.1 = meters.",
        },
        summaryOnly: {
          type: "boolean",
          description: "If true, returns OBJ metadata, byte size, and first 20 lines instead of full mesh text (default: true).",
        },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "get_rig_info",
    description:
      "Inspect MakeHuman's 163-bone rig.default skeleton hierarchy, bone parent relationships, pose presets, and interactive joint sliders.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Optional substring filter for bone names (e.g. 'shoulder', 'clavicle', 'spine', 'finger', 'jaw').",
        },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "get_hm08_topology",
    description:
      "Return exact reverse-engineered HM08 topology invariants (vertex/quad/UV counts, Euler characteristic, N/E poles, bilateral symmetry, helper vertex ranges) and optionally inspect any of the 144 HM08 vertex groups.",
    inputSchema: {
      type: "object",
      properties: {
        groupName: {
          type: "string",
          description: "Optional HM08 vertex group name (e.g. 'body', 'helper-tights', 'helper-skirt', 'joint-r-shoulder').",
        },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "generate_threejs_code",
    description:
      "Generate ready-to-run Three.js ES module code that constructs, morphs, rigs, dresses, and poses a MakeHuman HM08 character using makehuman-threejs.",
    inputSchema: {
      type: "object",
      properties: {
        preset: { type: "string", description: "Character preset name (default: 'Athletic Male')." },
        macro: { type: "object", additionalProperties: { type: "number" } },
        fine: { type: "object", additionalProperties: { type: "number" } },
        wardrobe: { type: "object", additionalProperties: { type: "string" } },
        pose: { type: "string", description: "Pose preset name (default: 'Relaxed Standing')." },
        includeRig: { type: "boolean", description: "Include 163-bone rig.default SkinnedMesh setup (default: true)." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "check_wardrobe_compatibility",
    description:
      "Inspect a set of CC0 wardrobe item IDs for slot conflicts, authored vs auto-synthesized delete_verts occlusion counts, z_depth values, and waist/sock layering behavior.",
    inputSchema: {
      type: "object",
      properties: {
        itemIds: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          description: "Array of wardrobe item IDs (e.g. ['top:toigo_fisherman_sweater', 'bottom:toigo_tiered_skirt', 'shoes:shoes02']).",
        },
      },
      required: ["itemIds"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
];

// ---------------------------------------------------------------------------
// MCP Resources & Prompts Definitions
// ---------------------------------------------------------------------------
export const MCP_RESOURCES = [
  {
    uri: "makehuman://catalog/wardrobe",
    name: "CC0 Wardrobe & Hairstyle Catalog",
    description: "Complete JSON catalog of all 181 bundled CC0 1.0 MakeHuman & MPFB2 clothes, hairstyles, footwear, and accessories.",
    mimeType: "application/json",
  },
  {
    uri: "makehuman://catalog/sliders",
    name: "HM08 Morph Sliders Manifest",
    description: "All 9 MakeHuman Macro sliders and 69 Fine Face/Torso/Limb morph sliders with exact IDs and value ranges.",
    mimeType: "application/json",
  },
  {
    uri: "makehuman://catalog/presets",
    name: "Character & Rig Pose Presets",
    description: "All 9 MakeHuman character presets and 7 rig.default pose presets.",
    mimeType: "application/json",
  },
  {
    uri: "makehuman://docs/llms",
    name: "Agent Quickstart (llms.txt)",
    description: "Concise machine-readable guide to MakeHuman Three.js routes, MCP tools, and API.",
    mimeType: "text/markdown",
  },
  {
    uri: "makehuman://docs/topology",
    name: "HM08 Reverse Engineering Report",
    description: "Technical breakdown of MakeHuman HM08 exact quad topology, symmetry, poles, joint cubes, and blueprint compression.",
    mimeType: "text/markdown",
  },
];

export const MCP_PROMPTS = [
  {
    name: "create_character_from_brief",
    description: "Turn a natural-language character description into a fully morphed, dressed, posed MakeHuman HM08 character with a live 3D Studio link.",
    arguments: [
      {
        name: "brief",
        description: "Natural-language character description (e.g. 'tall athletic female archaeologist wearing boots, cargo pants, and a ponytail, waving hello').",
        required: true,
      },
    ],
  },
  {
    name: "generate_threejs_integration",
    description: "Generate a complete Three.js integration snippet for loading, morphing, rigging, and dressing an HM08 character in a web app or game.",
    arguments: [
      {
        name: "useCase",
        description: "Target use case (e.g. 'RPG avatar creator', 'NPC generator', 'fashion virtual try-on').",
        required: true,
      },
    ],
  },
];

// ---------------------------------------------------------------------------
// Tool Execution
// ---------------------------------------------------------------------------
export function executeTool(name, args = {}, requestMeta = {}) {
  const ctx = getEngineContext();
  const origin = requestMeta.origin || "https://makehuman-threejs.appwrite.network";

  switch (name) {
    case "list_presets": {
      const characterPresets = [];
      for (const [presetName, cfg] of Object.entries(MAKEHUMAN_PRESETS)) {
        ctx.morphEngine.evaluatePositions(cfg);
        const m = ctx.morphEngine.computeMeasurements();
        characterPresets.push({
          name: presetName,
          macroEnabled: cfg.macroEnabled,
          estimatedAgeYears: ageSliderToYears(cfg.macro.age),
          gender: cfg.macro.gender,
          heightCm: Number(m.heightCm.toFixed(1)),
          heightImperial: m.heightImperial,
          headRatio: Number(m.headRatio.toFixed(1)),
          studioUrl: `${origin}/studio?preset=${encodeURIComponent(presetName)}`,
        });
      }
      const posePresets = Object.entries(MAKEHUMAN_POSE_PRESETS).map(([pName, def]) => ({
        name: pName,
        posedBoneCount: Object.keys(def.bones || {}).length,
        rootOffset: def.rootOffset || [0, 0, 0],
      }));
      return { characterPresets, posePresets };
    }

    case "list_morph_sliders": {
      const pack = (args.pack || "all").toLowerCase();
      const q = (args.query || "").trim().toLowerCase();
      const matchQ = (obj) =>
        !q ||
        obj.id.toLowerCase().includes(q) ||
        obj.label.toLowerCase().includes(q) ||
        (obj.uiGroup || "").toLowerCase().includes(q) ||
        (obj.description || "").toLowerCase().includes(q);

      const macro = pack === "all" || pack === "macro" ? MACRO_SLIDER_DEFS.filter(matchQ) : [];
      const fine =
        pack === "macro"
          ? []
          : ctx.manifest.sliders
              .filter((s) => (pack === "all" || s.pack === pack) && matchQ(s))
              .map((s) => ({
                id: s.id,
                label: s.label,
                pack: s.pack,
                uiGroup: s.uiGroup,
                min: s.bipolar ? -1 : 0,
                max: 1,
                bipolar: s.bipolar,
              }));
      return {
        totalMacro: macro.length,
        totalFine: fine.length,
        macro,
        fine,
      };
    }

    case "search_wardrobe": {
      const slot = (args.slot || "all").toLowerCase();
      const q = (args.query || "").trim().toLowerCase();
      const limit = clamp(Number(args.limit) || 40, 1, 200);

      const slotCounts = {};
      for (const it of ctx.wardrobeItems) slotCounts[it.slot] = (slotCounts[it.slot] || 0) + 1;

      const matches = ctx.wardrobeItems.filter((it) => {
        if (slot !== "all" && it.slot !== slot) return false;
        if (!q) return true;
        return (
          it.name.toLowerCase().includes(q) ||
          it.id.toLowerCase().includes(q) ||
          it.slot.toLowerCase().includes(q)
        );
      });

      return {
        license: "CC0-1.0",
        totalCatalogItems: ctx.wardrobeItems.length,
        slotCounts,
        totalMatches: matches.length,
        items: matches.slice(0, limit).map((it) => ({
          id: it.id,
          slot: it.slot,
          name: it.name,
          hasDiffuse: Boolean(it.resolvedDiffuse),
          hasNormal: Boolean(it.resolvedNormal),
          hasAo: Boolean(it.resolvedAo),
          defaultColor: it.defaultColor,
        })),
      };
    }

    case "design_character": {
      const { state, warnings: mWarn } = resolveMorphState(args, ctx);
      const { wardrobe, warnings: wWarn } = resolveWardrobeSelection(args.wardrobe, ctx);
      const { pose, warnings: pWarn } = resolvePoseConfig(args.pose);
      const skinTone = normalizeColorHex(args.skinTone);
      const hairTint = normalizeColorHex(args.hairTint);

      ctx.morphEngine.evaluatePositions(state);
      const measurements = roundMetrics(ctx.morphEngine.computeMeasurements());

      const cleanFine = {};
      for (const [k, v] of Object.entries(state.fine)) {
        if (Math.abs(v) > 0.001) cleanFine[k] = Number(v.toFixed(3));
      }
      const cleanPoseSliders = {};
      for (const [k, v] of Object.entries(pose.sliders)) {
        if (Math.abs(v) > 0.001) cleanPoseSliders[k] = Number(v.toFixed(3));
      }

      const characterConfig = {
        basemesh: "hm08",
        macroEnabled: state.macroEnabled,
        macro: state.macro,
        fine: cleanFine,
        wardrobe,
        pose: {
          preset: pose.preset,
          breathing: pose.breathing,
          sliders: cleanPoseSliders,
        },
        ...(skinTone ? { skinTone } : {}),
        ...(hairTint ? { hairTint } : {}),
      };

      const encoded = encodeStudioConfig(characterConfig);
      const studioUrl = `${origin}/studio?config=${encoded}`;

      return {
        studioUrl,
        summary: {
          estimatedAgeYears: ageSliderToYears(state.macro.age),
          genderLabel:
            state.macro.gender < 0.45
              ? `${Math.round((1 - state.macro.gender) * 100)}% Female`
              : state.macro.gender > 0.55
              ? `${Math.round(state.macro.gender * 100)}% Male`
              : "Neutral",
          equippedCount: Object.keys(wardrobe).length,
          posePreset: pose.preset,
        },
        measurements,
        characterConfig,
        warnings: [...mWarn, ...wWarn, ...pWarn],
      };
    }

    case "measure_character": {
      const { state, warnings } = resolveMorphState(args, ctx);
      const pos = ctx.morphEngine.evaluatePositions(state);
      const measurements = roundMetrics(ctx.morphEngine.computeMeasurements());

      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (let i = 0; i < 13380; i++) {
        const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }

      // Compute major joint world positions (meters, grounded to y = 0)
      const yOffset = -minY * 0.1;
      ctx.rig.updateBindPoseFromPositions(pos, 0.1, yOffset);
      const keyBones = [
        "root",
        "pelvis.L",
        "pelvis.R",
        "spine03",
        "neck01",
        "head",
        "shoulder01.L",
        "shoulder01.R",
        "elbow.L",
        "lowerarm01.L",
        "wrist.L",
        "wrist.R",
        "lowerleg01.L",
        "foot.L",
        "foot.R",
      ];
      const jointsMeters = {};
      for (const bName of keyBones) {
        const bi = ctx.rig.boneIndexByName.get(bName);
        if (bi === undefined) continue;
        jointsMeters[bName] = [
          Number(ctx.rig.headWorldCache[bi * 3].toFixed(4)),
          Number(ctx.rig.headWorldCache[bi * 3 + 1].toFixed(4)),
          Number(ctx.rig.headWorldCache[bi * 3 + 2].toFixed(4)),
        ];
      }

      return {
        measurements,
        boundingBoxCm: {
          min: [Number((minX * 10).toFixed(1)), 0, Number((minZ * 10).toFixed(1))],
          max: [
            Number((maxX * 10).toFixed(1)),
            Number(((maxY - minY) * 10).toFixed(1)),
            Number((maxZ * 10).toFixed(1)),
          ],
        },
        topology: {
          bodyVertices: 13380,
          bodyQuads: 13378,
          fullVertices: 19158,
          fullQuads: 18486,
        },
        jointsMeters,
        warnings,
      };
    }

    case "export_character_obj": {
      const { state, warnings } = resolveMorphState(args, ctx);
      const mode = args.mode === "full" ? "full" : "body";
      const scale = Number.isFinite(Number(args.scale)) && Number(args.scale) > 0 ? Number(args.scale) : 1.0;
      const summaryOnly = args.summaryOnly !== false;

      ctx.morphEngine.evaluatePositions(state);
      const objText = ctx.morphEngine.exportMorphedOBJ({ mode, scale });
      const lines = objText.split("\n");

      return {
        format: "Wavefront OBJ (exact HM08 quad topology)",
        license: "CC0-1.0",
        mode,
        scale,
        vertexCount: mode === "full" ? 19158 : 13380,
        quadCount: mode === "full" ? 18486 : 13378,
        lineCount: lines.length,
        byteLength: Buffer.byteLength(objText, "utf8"),
        measurements: roundMetrics(ctx.morphEngine.computeMeasurements()),
        warnings,
        ...(summaryOnly
          ? {
              previewLines: lines.slice(0, 20),
              note: "Pass summaryOnly=false to receive the full Wavefront .OBJ text.",
            }
          : { obj: objText }),
      };
    }

    case "get_rig_info": {
      const q = (args.query || "").trim().toLowerCase();
      const bones = ctx.rigMeta.bones
        .map((b, idx) => ({
          index: idx,
          name: b.name,
          parentIndex: b.parent,
          parentName: b.parent >= 0 ? ctx.rigMeta.bones[b.parent].name : null,
        }))
        .filter((b) => !q || b.name.toLowerCase().includes(q) || (b.parentName || "").toLowerCase().includes(q));

      return {
        rigName: "rig.default",
        license: "CC0-1.0",
        totalBones: ctx.rigMeta.bones.length,
        weightedVertices: ctx.rigMeta.vertexCount,
        matchedBones: bones.length,
        bones,
        posePresets: Object.keys(MAKEHUMAN_POSE_PRESETS),
        interactivePoseSliders: POSE_SLIDER_DEFS,
      };
    }

    case "get_hm08_topology": {
      const helperRanges = {};
      for (const gName of [
        "body",
        "helper-tights",
        "helper-skirt",
        "helper-hair",
        "helper-genital",
        "helper-l-eye",
        "helper-r-eye",
        "helper-upper-teeth",
        "helper-lower-teeth",
        "helper-tongue",
      ]) {
        const idx = getVertexGroupIndices(ctx.hm08, gName);
        if (idx.length > 0) {
          helperRanges[gName] = { count: idx.length, minVertex: idx[0], maxVertex: idx[idx.length - 1] };
        }
      }

      let groupDetail = null;
      if (args.groupName) {
        const gIdx = getVertexGroupIndices(ctx.hm08, args.groupName);
        groupDetail =
          gIdx.length > 0
            ? {
                groupName: args.groupName,
                vertexCount: gIdx.length,
                minVertex: gIdx[0],
                maxVertex: gIdx[gIdx.length - 1],
                sampleVertices: Array.from(gIdx.slice(0, 20)),
              }
            : {
                groupName: args.groupName,
                found: false,
                availableGroupsSample: HM08_VERTEX_GROUP_NAMES.slice(0, 30),
              };
      }

      return {
        basemesh: "hm08",
        license: "CC0-1.0",
        units: "decimeters (Y-up; multiply by 0.1 for Three.js meters)",
        meta: HM08_META,
        bodyManifold: {
          vertices: 13380,
          edges: 26756,
          quads: 13378,
          eulerCharacteristic: 2,
          nPolesValence3: 164,
          ePolesValence5: 156,
          bilateralSymmetry: "Exact X-mirror (v[mirror[i]] === (-x, y, z) to 0.0000 dm)",
        },
        landmarkRegions: Object.keys(HM08_CONFIG.dimensions || {}),
        totalVertexGroups: HM08_VERTEX_GROUP_NAMES.length,
        helperRanges,
        ...(groupDetail ? { groupDetail } : {}),
      };
    }

    case "generate_threejs_code": {
      const { state, warnings: mWarn } = resolveMorphState(
        { preset: args.preset || "Athletic Male", macro: args.macro, fine: args.fine },
        ctx
      );
      const { wardrobe, warnings: wWarn } = resolveWardrobeSelection(
        args.wardrobe || {
          hair: "hair:short01",
          outfit: "outfit:male_casualsuit01",
          shoes: "shoes:shoes02",
        },
        ctx
      );
      const posePreset = args.pose || "Relaxed Standing";
      const includeRig = args.includeRig !== false;

      const cleanFine = {};
      for (const [k, v] of Object.entries(state.fine)) {
        if (Math.abs(v) > 0.001) cleanFine[k] = v;
      }
      const wardrobeList = Object.values(wardrobe);

      const code = `import * as THREE from "three";
import {
  createMakeHumanBaseMesh,
  generateHM08Topology,
  MakeHumanMorphEngine,${includeRig ? "\n  MakeHumanRig,\n  createDefaultPoseState," : ""}
  loadWardrobeItemFromURL,
  resolveWardrobeLayering,
} from "makehuman-threejs";

export async function createCharacter(scene, dataBaseUrl = "./data") {
  // 1. Reconstruct exact MakeHuman HM08 base mesh synchronously
  const hm08 = generateHM08Topology();
  const bundle = createMakeHumanBaseMesh({
    mode: "anatomy",
    scale: 0.1, // HM08 decimeters -> meters
    centerToGround: true,
  });
  scene.add(bundle.group);

  // 2. Load 250 CC0 morph targets & apply character shape
  const manifest = await (await fetch(\`\${dataBaseUrl}/target-packs/manifest.json\`)).json();
  const morphEngine = new MakeHumanMorphEngine(hm08, manifest);
  await morphEngine.loadPacksFromURL(\`\${dataBaseUrl}/target-packs\`, ["macro", "face", "torso", "limbs"]);

  const morphState = ${JSON.stringify(
    { macroEnabled: state.macroEnabled, macro: state.macro, fine: cleanFine },
    null,
    4
  ).replace(/\n/g, "\n  ")};
  morphEngine.applyToBundle(bundle, morphState, { keepFeetOnGround: true });
${
  includeRig
    ? `
  // 3. Bind MakeHuman's 163-bone rig.default skeleton
  const rigMeta = await (await fetch(\`\${dataBaseUrl}/target-packs/rig-default.json\`)).json();
  const rigBytes = new Uint8Array(await (await fetch(\`\${dataBaseUrl}/target-packs/rig-default.mhsk\`)).arrayBuffer());
  const rig = new MakeHumanRig(hm08, rigMeta, rigBytes);
  rig.attachSkinningToHM08Geometry(bundle.geometry);
  const skinnedBody = new THREE.SkinnedMesh(bundle.geometry, bundle.mesh.material);
  bundle.group.remove(bundle.mesh);
  bundle.group.add(rig.rootBone, skinnedBody);
  rig.bindSkinnedMesh(skinnedBody);
  bundle.mesh = skinnedBody;
  rig.updateBindPoseFromPositions(bundle.topology.currentBasePositions, 0.1, bundle.topology.yOffset);

  const pose = createDefaultPoseState();
  pose.preset = ${JSON.stringify(posePreset)};
  rig.applyPose(pose);
`
    : ""
}
  // 4. Load, refit, skin, and cleanly layer CC0 .mhclo wardrobe assets
  const catalog = await (await fetch(\`\${dataBaseUrl}/wardrobe/catalog.json\`)).json();
  const itemIds = ${JSON.stringify(wardrobeList)};
  const equipped = [];
  for (const id of itemIds) {
    const meta = catalog.items.find((i) => i.id === id);
    if (!meta) continue;
    const item = await loadWardrobeItemFromURL(\`\${dataBaseUrl}/wardrobe\`, meta);
    item.createMesh(${includeRig ? "rig" : "null"});
    item.refit(bundle.topology.currentBasePositions, 0.1, bundle.topology.yOffset);
    bundle.group.add(item.mesh);
    equipped.push(item);
  }

  const needsRefit = resolveWardrobeLayering(bundle.geometry, equipped, {
    enableBodyMask: true,
    sockMode: "auto",
    topBottomMode: "auto",
    neutralBasePositions: hm08.positions,
  });
  if (needsRefit) {
    for (const item of equipped) {
      item.refit(bundle.topology.currentBasePositions, 0.1, bundle.topology.yOffset);
    }
  }

  return { bundle, morphEngine${includeRig ? ", rig" : ""}, equipped };
}
`;
      return {
        language: "javascript",
        code,
        warnings: [...mWarn, ...wWarn],
      };
    }

    case "check_wardrobe_compatibility": {
      const ids = Array.isArray(args.itemIds) ? args.itemIds : [];
      const found = [];
      const missing = [];
      const bySlot = new Map();
      const conflicts = [];

      for (const id of ids) {
        const meta = ctx.wardrobeById.get(id);
        if (!meta) {
          missing.push(id);
          continue;
        }
        if (bySlot.has(meta.slot)) {
          conflicts.push(`Multiple items in slot "${meta.slot}": ${bySlot.get(meta.slot).id} and ${meta.id}`);
        }
        bySlot.set(meta.slot, meta);

        let cached = ctx.mhcloCache.get(id);
        if (!cached) {
          const mhclo = parseMHCLO(fs.readFileSync(path.join(ctx.wardrobeDir, meta.mhclo), "utf8"));
          const obj = parseGarmentOBJ(fs.readFileSync(path.join(ctx.wardrobeDir, meta.obj), "utf8"));
          const item = new MakeHumanWardrobeItem(meta, mhclo, obj, new THREE.MeshStandardMaterial());
          const effDv = getEffectiveDeleteVerts(item, ctx.bodyGeom, ctx.hm08.positions);
          cached = {
            id: meta.id,
            slot: meta.slot,
            name: meta.name,
            vertexCount: obj.origVertexCount,
            zDepth: mhclo.zDepth,
            authoredDeleteVerts: mhclo.deleteVerts.length,
            effectiveDeleteVerts: effDv.length,
            usedAutoDeleteVerts: mhclo.deleteVerts.length === 0 && effDv.length > 0,
            hasFootwearSockShell: item.sockShell.hasSockShell,
          };
          ctx.mhcloCache.set(id, cached);
        }
        found.push(cached);
      }

      if (bySlot.has("outfit") && bySlot.has("dress")) {
        conflicts.push("outfit and dress are mutually exclusive.");
      }
      if ((bySlot.has("outfit") || bySlot.has("dress")) && (bySlot.has("top") || bySlot.has("bottom"))) {
        conflicts.push("Full outfit/dress conflicts with separate top/bottom slots.");
      }

      const notes = [];
      if (bySlot.has("top") && bySlot.has("bottom")) {
        notes.push("Auto top/bottom waist layering active: sweaters/shirts tuck cleanly into skirts/pants; coats/tunics drape over.");
      }
      if (bySlot.has("shoes") && (bySlot.has("bottom") || bySlot.has("socks"))) {
        notes.push("Auto shoe/sock layering active: prevents leggings/sock clipping and hides built-in shoe socks when standalone socks are worn.");
      }

      return {
        compatible: conflicts.length === 0 && missing.length === 0,
        items: found,
        missing,
        conflicts,
        layeringNotes: notes,
      };
    }

    default:
      throw new Error(`Unknown MCP tool: "${name}"`);
  }
}

export function readResource(uri, requestMeta = {}) {
  const ctx = getEngineContext();
  const origin = requestMeta.origin || "https://makehuman-threejs.appwrite.network";

  if (uri === "makehuman://catalog/wardrobe") {
    return {
      uri,
      mimeType: "application/json",
      text: JSON.stringify(
        {
          license: "CC0-1.0",
          totalItems: ctx.wardrobeItems.length,
          items: ctx.wardrobeItems.map((it) => ({
            id: it.id,
            slot: it.slot,
            name: it.name,
            defaultColor: it.defaultColor,
          })),
        },
        null,
        2
      ),
    };
  }
  if (uri === "makehuman://catalog/sliders") {
    return {
      uri,
      mimeType: "application/json",
      text: JSON.stringify({ macro: MACRO_SLIDER_DEFS, fine: ctx.manifest.sliders }, null, 2),
    };
  }
  if (uri === "makehuman://catalog/presets") {
    return {
      uri,
      mimeType: "application/json",
      text: JSON.stringify(
        {
          characterPresets: MAKEHUMAN_PRESETS,
          posePresets: MAKEHUMAN_POSE_PRESETS,
          poseSliders: POSE_SLIDER_DEFS,
        },
        null,
        2
      ),
    };
  }
  if (uri === "makehuman://docs/llms") {
    return { uri, mimeType: "text/markdown", text: buildLlmsTxt(origin) };
  }
  if (uri === "makehuman://docs/topology") {
    const fp = resolveDocsPath("hm08-reverse-engineering.md");
    const text = fp
      ? fs.readFileSync(fp, "utf8")
      : "# HM08 Topology\n19,158 vertices, 18,486 pure quads, 21,334 UVs, exact bilateral X-symmetry.";
    return { uri, mimeType: "text/markdown", text };
  }
  throw new Error(`Unknown MCP resource URI: "${uri}"`);
}

export function getPrompt(name, args = {}) {
  if (name === "create_character_from_brief") {
    const brief = args.brief || "an athletic adult explorer in casual clothes";
    return {
      description: "Design a MakeHuman HM08 character from a natural-language brief and return a live 3D Studio link.",
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text:
              `Create a MakeHuman HM08 3D character matching this brief: "${brief}".\n\n` +
              `1. Call \`list_presets\` and \`search_wardrobe\` (for hair, outfit/dress or top+bottom, shoes, and any relevant accessories) to pick exact valid IDs.\n` +
              `2. Call \`list_morph_sliders\` if fine facial/body tweaks will elevate the character.\n` +
              `3. Call \`design_character\` with the chosen preset, macro/fine morphs, wardrobe IDs, skinTone, and pose.\n` +
              `4. Present the exact anthropometric measurements (height, head ratio), equipped CC0 wardrobe list, and the clickable live \`studioUrl\` preview link.`,
          },
        },
      ],
    };
  }
  if (name === "generate_threejs_integration") {
    const useCase = args.useCase || "interactive 3D character customizer";
    return {
      description: "Generate a production Three.js integration snippet for makehuman-threejs.",
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text:
              `Generate a clean Three.js ES module integration of \`makehuman-threejs\` for: "${useCase}".\n` +
              `Call \`search_wardrobe\` to pick fitting CC0 starter items, then call \`generate_threejs_code\` with \`includeRig: true\` and explain how real-time morphing, rig rebinding, and .mhclo layering work together.`,
          },
        },
      ],
    };
  }
  throw new Error(`Unknown MCP prompt: "${name}"`);
}

// ---------------------------------------------------------------------------
// JSON-RPC 2.0 Dispatcher (Single Message or Batch Array)
// ---------------------------------------------------------------------------
function jsonRpcError(id, code, message, data) {
  const err = { code, message };
  if (data !== undefined) err.data = data;
  return { jsonrpc: "2.0", id: id ?? null, error: err };
}

export async function handleSingleJsonRpc(msg, requestMeta = {}) {
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return jsonRpcError(msg?.id ?? null, -32600, "Invalid JSON-RPC 2.0 request");
  }

  const { id, method, params = {} } = msg;
  const isNotification = id === undefined || id === null;

  try {
    if (method === "notifications/initialized" || method === "notifications/cancelled") {
      return null;
    }
    if (method === "initialize") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
            prompts: { listChanged: false },
          },
          serverInfo: MCP_SERVER_INFO,
          instructions: MCP_INSTRUCTIONS,
        },
      };
    }
    if (method === "ping") {
      return { jsonrpc: "2.0", id, result: {} };
    }
    if (method === "tools/list") {
      return { jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } };
    }
    if (method === "tools/call") {
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};
      if (!toolName) return jsonRpcError(id, -32602, "Missing required params.name");
      try {
        const resultObj = executeTool(toolName, toolArgs, requestMeta);
        return {
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: JSON.stringify(resultObj, null, 2) }],
            structuredContent: resultObj,
          },
        };
      } catch (toolErr) {
        return {
          jsonrpc: "2.0",
          id,
          result: {
            isError: true,
            content: [{ type: "text", text: toolErr.message || String(toolErr) }],
          },
        };
      }
    }
    if (method === "resources/list") {
      return { jsonrpc: "2.0", id, result: { resources: MCP_RESOURCES } };
    }
    if (method === "resources/read") {
      if (!params?.uri) return jsonRpcError(id, -32602, "Missing required params.uri");
      const content = readResource(params.uri, requestMeta);
      return { jsonrpc: "2.0", id, result: { contents: [content] } };
    }
    if (method === "prompts/list") {
      return { jsonrpc: "2.0", id, result: { prompts: MCP_PROMPTS } };
    }
    if (method === "prompts/get") {
      if (!params?.name) return jsonRpcError(id, -32602, "Missing required params.name");
      const prompt = getPrompt(params.name, params.arguments || {});
      return { jsonrpc: "2.0", id, result: prompt };
    }

    if (isNotification) return null;
    return jsonRpcError(id, -32601, `Method not found: ${method}`);
  } catch (err) {
    if (isNotification) return null;
    return jsonRpcError(id, -32603, err.message || "Internal MCP server error");
  }
}

export async function handleMcpPayload(payload, requestMeta = {}) {
  if (Array.isArray(payload)) {
    if (payload.length === 0) {
      return jsonRpcError(null, -32600, "Empty JSON-RPC batch");
    }
    const results = [];
    for (const item of payload) {
      const res = await handleSingleJsonRpc(item, requestMeta);
      if (res !== null) results.push(res);
    }
    return results.length > 0 ? results : null;
  }
  return handleSingleJsonRpc(payload, requestMeta);
}
