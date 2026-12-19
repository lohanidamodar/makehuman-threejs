#!/usr/bin/env node
/**
 * Verify MakeHuman CC0 binary target packs and multilinear morphing engine in Node + Three.js.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

import {
  MAKEHUMAN_PRESETS,
  MakeHumanMorphEngine,
  createMakeHumanBaseMesh,
  generateHM08Topology,
} from "../src/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PACKS_DIR = path.join(ROOT, "data", "target-packs");
const RAW_TARGETS_DIR = path.join(ROOT, "data", "makehuman-hm08", "targets");

const hm08 = generateHM08Topology();
const manifest = JSON.parse(fs.readFileSync(path.join(PACKS_DIR, "manifest.json"), "utf8"));
const engine = new MakeHumanMorphEngine(hm08, manifest);

console.log("=== 1. LOAD & DECODE ALL 4 BINARY TARGET PACKS ===");
const t0 = performance.now();
for (const packName of ["macro", "face", "torso", "limbs"]) {
  const bytes = new Uint8Array(fs.readFileSync(path.join(PACKS_DIR, `${packName}.mhtp`)));
  engine.addPackBytes(packName, bytes);
}
const t1 = performance.now();
console.log(
  `  Loaded ${engine.targets.size} MakeHuman CC0 morph targets across 4 packs in ${(t1 - t0).toFixed(1)} ms`
);
assert.equal(engine.targets.size, 250);

console.log("\n=== 2. SPOT-CHECK DECODED TARGETS AGAINST ORIGINAL .target.gz ===");
const spotChecks = [
  ["caucasian-male-young", "macrodetails/caucasian-male-young.target.gz"],
  ["african-female-baby", "macrodetails/african-female-baby.target.gz"],
  ["universal-male-young-maxmuscle-maxweight", "macrodetails/universal-male-young-maxmuscle-maxweight.target.gz"],
  ["height/male-young-maxheight", "macrodetails/height/male-young-averagemuscle-averageweight-maxheight.target.gz"],
  ["nose/nose-scale-vert-incr", "nose/nose-scale-vert-incr.target.gz"],
  ["arms/r-upperarm-muscle-incr", "arms/r-upperarm-muscle-incr.target.gz"],
];

for (const [key, relPath] of spotChecks) {
  const decoded = engine.targets.get(key);
  assert.ok(decoded, `Missing decoded target ${key}`);
  const decMap = new Map();
  for (let i = 0; i < decoded.indices.length; i++) {
    decMap.set(decoded.indices[i], [
      decoded.deltas[i * 3],
      decoded.deltas[i * 3 + 1],
      decoded.deltas[i * 3 + 2],
    ]);
  }
  const origLines = zlib
    .gunzipSync(fs.readFileSync(path.join(RAW_TARGETS_DIR, relPath)))
    .toString("utf8")
    .split(/\r?\n/);

  let maxErr = 0;
  let checked = 0;
  for (const raw of origLines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const p = line.split(/\s+/);
    if (p.length !== 4 || !/^\d+$/.test(p[0])) continue;
    const vi = parseInt(p[0], 10);
    if (vi >= 19158) continue;
    const dx = parseFloat(p[1]);
    const dy = parseFloat(p[2]);
    const dz = parseFloat(p[3]);
    if (Math.abs(dx) < 5e-4 && Math.abs(dy) < 5e-4 && Math.abs(dz) < 5e-4) continue;
    const got = decMap.get(vi) || [0, 0, 0];
    maxErr = Math.max(maxErr, Math.abs(got[0] - dx), Math.abs(got[1] - dy), Math.abs(got[2] - dz));
    checked++;
  }
  assert.ok(maxErr <= 0.0011, `Target ${key} maxErr=${maxErr}`);
  console.log(`  PASS: ${key} (${checked} non-zero verts, max diff = ${maxErr.toFixed(4)} dm)`);
}

console.log("\n=== 3. EVALUATE ALL MAKEHUMAN PRESETS ON THREE.JS BUNDLE ===");
const bundle = createMakeHumanBaseMesh({
  mode: "anatomy",
  scale: 0.1,
  centerToGround: true,
  includeQuadWireframe: true,
  includePoles: true,
  includeJoints: true,
  includeLandmarks: true,
});

for (const [name, preset] of Object.entries(MAKEHUMAN_PRESETS)) {
  const m = engine.applyToBundle(bundle, preset, { keepFeetOnGround: true });
  const posArr = bundle.geometry.getAttribute("position").array;
  const normArr = bundle.geometry.getAttribute("normal").array;
  for (let i = 0; i < posArr.length; i++) assert.ok(Number.isFinite(posArr[i]));
  for (let i = 0; i < normArr.length; i += 3) {
    const l = Math.hypot(normArr[i], normArr[i + 1], normArr[i + 2]);
    assert.ok(Math.abs(l - 1) < 1e-4, `Bad normal length ${l}`);
  }
  console.log(
    `  ${name.padEnd(28)}: height=${m.heightCm.toFixed(1)} cm (${m.heightImperial}), ` +
      `headRatio=1:${m.headRatio.toFixed(1)}, torsoW=${m.torsoWidthCm.toFixed(1)} cm, ` +
      `targets=${m.activeTargets}, eval=${m.evalMs.toFixed(2)} ms`
  );
}

// Sanity check ordering: Baby < Child < Slender Female < Athletic Male
const mBaby = engine.applyToBundle(bundle, MAKEHUMAN_PRESETS["Toddler / Baby"]);
const mChild = engine.applyToBundle(bundle, MAKEHUMAN_PRESETS["Young Child (~7 yrs)"]);
const mFemale = engine.applyToBundle(bundle, MAKEHUMAN_PRESETS["Slender Female"]);
const mMale = engine.applyToBundle(bundle, MAKEHUMAN_PRESETS["Athletic Male"]);
assert.ok(mBaby.heightCm < mChild.heightCm, "Baby must be shorter than Child");
assert.ok(mChild.heightCm < mFemale.heightCm, "Child must be shorter than Adult Female");
assert.ok(mFemale.heightCm < mMale.heightCm, "Slender Female must be shorter than Athletic Male");

console.log("\nALL MORPH ENGINE VERIFICATION CHECKS PASSED 100%!");
