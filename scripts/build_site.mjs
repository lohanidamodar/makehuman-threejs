#!/usr/bin/env node
/**
 * Zero-dependency static site builder for Appwrite Sites (and any static host).
 *
 * Produces a self-hosted, production-ready `dist/` directory:
 *  - Vendors minified Three.js ESM + OrbitControls from node_modules/three (~730 KB)
 *  - Copies index.html (rewritten to self-hosted vendor importmap), demo/, src/,
 *    data/target-packs/, data/wardrobe/, and license files
 *  - Verifies that every asset referenced in manifest.json & catalog.json exists in dist/
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "dist");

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

console.log("=== Building MakeHuman Three.js Studio for Appwrite Sites ===");
fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });

// 1. Copy runtime code and compiled/optimized runtime data
copyRecursive(path.join(ROOT, "src"), path.join(DIST, "src"));
copyRecursive(path.join(ROOT, "demo"), path.join(DIST, "demo"));
copyRecursive(path.join(ROOT, "data", "target-packs"), path.join(DIST, "data", "target-packs"));
copyRecursive(path.join(ROOT, "data", "wardrobe"), path.join(DIST, "data", "wardrobe"));

if (fs.existsSync(path.join(ROOT, "LICENSE"))) {
  fs.copyFileSync(path.join(ROOT, "LICENSE"), path.join(DIST, "LICENSE"));
}
const assetLicense = path.join(ROOT, "data", "makehuman-hm08", "LICENSE.ASSETS.md");
if (fs.existsSync(assetLicense)) {
  fs.copyFileSync(assetLicense, path.join(DIST, "LICENSE.ASSETS.md"));
}

// 2. Vendor minified Three.js ESM + OrbitControls (zero external CDN dependency)
const vendorDir = path.join(DIST, "vendor", "three");
const vendorAddonsControls = path.join(vendorDir, "addons", "controls");
fs.mkdirSync(vendorAddonsControls, { recursive: true });

const threePkg = path.join(ROOT, "node_modules", "three");
fs.copyFileSync(
  path.join(threePkg, "build", "three.module.min.js"),
  path.join(vendorDir, "three.module.min.js")
);
fs.copyFileSync(
  path.join(threePkg, "build", "three.core.min.js"),
  path.join(vendorDir, "three.core.min.js")
);
fs.copyFileSync(
  path.join(threePkg, "examples", "jsm", "controls", "OrbitControls.js"),
  path.join(vendorAddonsControls, "OrbitControls.js")
);

// 3. Rewrite index.html importmap to self-hosted vendor paths
const indexHtml = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const distHtml = indexHtml
  .replace(
    '"./node_modules/three/build/three.module.js"',
    '"./vendor/three/three.module.min.js"'
  )
  .replace(
    '"./node_modules/three/examples/jsm/"',
    '"./vendor/three/addons/"'
  );
if (distHtml.includes("./node_modules/")) {
  throw new Error("Failed to rewrite all ./node_modules/ references in dist/index.html");
}
fs.writeFileSync(path.join(DIST, "index.html"), distHtml, "utf8");

// 4. Integrity check: confirm every manifest & wardrobe catalog asset exists inside dist/
const targetManifest = JSON.parse(
  fs.readFileSync(path.join(DIST, "data", "target-packs", "manifest.json"), "utf8")
);
for (const info of Object.values(targetManifest.packs)) {
  const fp = path.join(DIST, "data", "target-packs", info.file);
  if (!fs.existsSync(fp)) throw new Error(`Missing dist target pack: ${fp}`);
}
for (const rf of ["rig-default.json", "rig-default.mhsk"]) {
  if (!fs.existsSync(path.join(DIST, "data", "target-packs", rf))) {
    throw new Error(`Missing dist rig file: ${rf}`);
  }
}

const catalog = JSON.parse(
  fs.readFileSync(path.join(DIST, "data", "wardrobe", "catalog.json"), "utf8")
);
let checkedRefs = 0;
for (const item of catalog.items) {
  for (const key of ["mhclo", "obj", "mhmat", "resolvedDiffuse", "resolvedNormal", "resolvedAo"]) {
    const rel = item[key];
    if (!rel) continue;
    const fp = path.join(DIST, "data", "wardrobe", rel);
    if (!fs.existsSync(fp)) {
      throw new Error(`Missing dist wardrobe asset (${item.id}.${key}): ${rel}`);
    }
    checkedRefs++;
  }
}

const { files, bytes } = walkStats(DIST);
console.log(
  `Build complete! dist/ has ${files.toLocaleString()} files (${(bytes / 1048576).toFixed(2)} MB), ` +
    `${checkedRefs} wardrobe references verified.`
);
