#!/usr/bin/env node
/**
 * Post-build asset bundler for Astro SSR on Appwrite Sites.
 *
 * Copies runtime client libraries (`src/`, `demo/`, self-hosted minified `vendor/three/`)
 * and compiled CC0 data (`data/target-packs/`, `data/wardrobe/`) into `dist/client/`
 * so both Appwrite Sites' static CDN layer and `node dist/server/entry.mjs` serve every asset
 * with zero external CDN dependencies and zero Git duplication.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DIST_CLIENT = path.join(ROOT, "dist", "client");

function copyRecursive(src, dst) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dst, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }
}

function walkStats(dir) {
  let files = 0;
  let bytes = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const sub = walkStats(full);
      files += sub.files;
      bytes += sub.bytes;
    } else {
      files++;
      bytes += fs.statSync(full).size;
    }
  }
  return { files, bytes };
}

if (!fs.existsSync(DIST_CLIENT)) {
  throw new Error("dist/client/ not found — run `astro build` first.");
}

console.log("=== Bundling MakeHuman HM08 runtime assets into dist/client/ ===");

// 1. Copy runtime ES modules, studio UI assets, morph/rig packs, and optimized WebP wardrobe
copyRecursive(path.join(ROOT, "src"), path.join(DIST_CLIENT, "src"));
copyRecursive(path.join(ROOT, "demo"), path.join(DIST_CLIENT, "demo"));
copyRecursive(path.join(ROOT, "data", "target-packs"), path.join(DIST_CLIENT, "data", "target-packs"));
copyRecursive(path.join(ROOT, "data", "wardrobe"), path.join(DIST_CLIENT, "data", "wardrobe"));

if (fs.existsSync(path.join(ROOT, "LICENSE"))) {
  fs.copyFileSync(path.join(ROOT, "LICENSE"), path.join(DIST_CLIENT, "LICENSE"));
}
const assetLicense = path.join(ROOT, "data", "makehuman-hm08", "LICENSE.ASSETS.md");
if (fs.existsSync(assetLicense)) {
  fs.copyFileSync(assetLicense, path.join(DIST_CLIENT, "LICENSE.ASSETS.md"));
}

// 2. Vendor minified Three.js ESM + OrbitControls
const vendorDir = path.join(DIST_CLIENT, "vendor", "three");
const vendorControls = path.join(vendorDir, "addons", "controls");
fs.mkdirSync(vendorControls, { recursive: true });

const threePkg = path.join(ROOT, "node_modules", "three");
fs.copyFileSync(path.join(threePkg, "build", "three.module.min.js"), path.join(vendorDir, "three.module.min.js"));
fs.copyFileSync(path.join(threePkg, "build", "three.core.min.js"), path.join(vendorDir, "three.core.min.js"));
fs.copyFileSync(
  path.join(threePkg, "examples", "jsm", "controls", "OrbitControls.js"),
  path.join(vendorControls, "OrbitControls.js")
);

// 3. Verify every manifest & wardrobe reference exists inside dist/client/
const targetManifest = JSON.parse(
  fs.readFileSync(path.join(DIST_CLIENT, "data", "target-packs", "manifest.json"), "utf8")
);
for (const info of Object.values(targetManifest.packs)) {
  const fp = path.join(DIST_CLIENT, "data", "target-packs", info.file);
  if (!fs.existsSync(fp)) throw new Error(`Missing target pack in dist/client: ${fp}`);
}
for (const rf of ["rig-default.json", "rig-default.mhsk"]) {
  if (!fs.existsSync(path.join(DIST_CLIENT, "data", "target-packs", rf))) {
    throw new Error(`Missing rig file in dist/client: ${rf}`);
  }
}

const catalog = JSON.parse(
  fs.readFileSync(path.join(DIST_CLIENT, "data", "wardrobe", "catalog.json"), "utf8")
);
let checkedRefs = 0;
for (const item of catalog.items) {
  for (const key of ["mhclo", "obj", "mhmat", "resolvedDiffuse", "resolvedNormal", "resolvedAo"]) {
    const rel = item[key];
    if (!rel) continue;
    const fp = path.join(DIST_CLIENT, "data", "wardrobe", rel);
    if (!fs.existsSync(fp)) {
      throw new Error(`Missing wardrobe asset in dist/client (${item.id}.${key}): ${rel}`);
    }
    checkedRefs++;
  }
}

const stats = walkStats(path.join(ROOT, "dist"));
console.log(
  `Appwrite SSR build complete! dist/ has ${stats.files.toLocaleString()} files ` +
    `(${(stats.bytes / 1048576).toFixed(2)} MB), ${checkedRefs} wardrobe references verified.`
);
