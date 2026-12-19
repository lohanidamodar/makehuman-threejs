#!/usr/bin/env node
/**
 * Verify MakeHuman rig.default SkinnedMesh, all 7 Pose presets, and all extracted CC0 .mhclo clothes/hair.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import * as THREE from "three";

import {
  MAKEHUMAN_POSE_PRESETS,
  MAKEHUMAN_PRESETS,
  MakeHumanMorphEngine,
  MakeHumanRig,
  MakeHumanWardrobeItem,
  applyBodyDeleteVertsMask,
  createDefaultPoseState,
  createMakeHumanGeometry,
  generateHM08Topology,
  getEffectiveDeleteVerts,
  parseGarmentOBJ,
  parseMHCLO,
  parseMHMAT,
  resolveWardrobeLayering,
} from "../src/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PACKS_DIR = path.join(ROOT, "data", "target-packs");
const WARDROBE_DIR = path.join(ROOT, "data", "wardrobe");

// Preserve catalog.json (verify all resolved textures exist on disk!)
const catalogPath = path.join(WARDROBE_DIR, "catalog.json");
const catalog = JSON.parse(fs.readFileSync(catalogPath, "utf8"));

console.log("=== 1. INITIALIZE HM08 + RIG.DEFAULT (163 BONES) ===");
const hm08 = generateHM08Topology();
const rigMeta = JSON.parse(fs.readFileSync(path.join(PACKS_DIR, "rig-default.json"), "utf8"));
const rigBytes = new Uint8Array(fs.readFileSync(path.join(PACKS_DIR, "rig-default.mhsk")));
const t0 = performance.now();
const rig = new MakeHumanRig(hm08, rigMeta, rigBytes);
const t1 = performance.now();
assert.equal(rig.boneCount, 163);
assert.equal(rig.skeleton.bones.length, 163);
console.log(`  PASS: Built 163-bone rig.default skeleton in ${(t1 - t0).toFixed(2)} ms`);

// Verify body skinning weights sum to 1.0 across all 19,158 HM08 vertices
for (let vi = 0; vi < 19158; vi++) {
  const s =
    rig.baseSkinWeights[vi * 4] +
    rig.baseSkinWeights[vi * 4 + 1] +
    rig.baseSkinWeights[vi * 4 + 2] +
    rig.baseSkinWeights[vi * 4 + 3];
  assert.ok(Math.abs(s - 1.0) < 1e-3, `Vertex ${vi} skin weight sum ${s}`);
}
console.log("  PASS: All 19,158 HM08 vertex skin weights normalized to 1.0");

// Attach skinning to body+anatomy SkinnedMesh
const bodyGeom = createMakeHumanGeometry({ mode: "anatomy", scale: 0.1, centerToGround: true });
rig.attachSkinningToHM08Geometry(bodyGeom);
const bodySkinned = new THREE.SkinnedMesh(bodyGeom, new THREE.MeshStandardMaterial());
rig.bindSkinnedMesh(bodySkinned);

// Verify morph-aware rebinding + all 7 Pose presets
const manifest = JSON.parse(fs.readFileSync(path.join(PACKS_DIR, "manifest.json"), "utf8"));
const morphEngine = new MakeHumanMorphEngine(hm08, manifest);
morphEngine.addPackBytes("macro", new Uint8Array(fs.readFileSync(path.join(PACKS_DIR, "macro.mhtp"))));

for (const presetName of Object.keys(MAKEHUMAN_POSE_PRESETS)) {
  const pState = createDefaultPoseState();
  pState.preset = presetName;
  rig.applyPose(pState);
  for (const b of rig.bones) {
    assert.ok(Number.isFinite(b.matrixWorld.elements[12]));
    assert.ok(Number.isFinite(b.matrixWorld.elements[13]));
    assert.ok(Number.isFinite(b.matrixWorld.elements[14]));
  }
}
console.log(`  PASS: All ${Object.keys(MAKEHUMAN_POSE_PRESETS).length} MakeHuman Pose presets validated with zero NaNs`);

console.log("\n=== 2. VERIFY ALL EXTRACTED CC0 .MHCLO CLOTHES, HAIR, SHOES & BROWS ===");
const babyPos = morphEngine.evaluatePositions(MAKEHUMAN_PRESETS["Toddler / Baby"]).slice();
const babyMinY = morphEngine.lastMinBodyY;
const malePos = morphEngine.evaluatePositions(MAKEHUMAN_PRESETS["Athletic Male"]).slice();
const maleMinY = morphEngine.lastMinBodyY;
const equippedItems = [];
const loadedById = new Map();

let verifiedCount = 0;
let missingTexCount = 0;
const slotCounts = {};

for (const meta of catalog.items) {
  if (meta.slot === "eyes") continue; // body already includes helper-l/r-eye
  const mhclo = parseMHCLO(fs.readFileSync(path.join(WARDROBE_DIR, meta.mhclo), "utf8"));
  const objData = parseGarmentOBJ(fs.readFileSync(path.join(WARDROBE_DIR, meta.obj), "utf8"));
  const mhmat = meta.mhmat
    ? parseMHMAT(fs.readFileSync(path.join(WARDROBE_DIR, meta.mhmat), "utf8"))
    : null;

  assert.ok(mhclo.vertexCount > 0, `Empty mhclo ${meta.id}`);
  assert.ok(objData.origVertexCount > 0, `Empty obj ${meta.id}`);

  // Verify every resolved texture file exists on disk with > 0 bytes
  for (const tk of ["resolvedDiffuse", "resolvedNormal", "resolvedAo"]) {
    if (meta[tk]) {
      const fp = path.join(WARDROBE_DIR, meta[tk]);
      if (!fs.existsSync(fp) || fs.statSync(fp).size === 0) {
        missingTexCount++;
        assert.fail(`Missing texture ${meta[tk]} for ${meta.id}`);
      }
    }
  }

  const item = new MakeHumanWardrobeItem(meta, mhclo, objData, new THREE.MeshStandardMaterial());
  item.createMesh(rig);

  // Refit onto BOTH Athletic Male AND Toddler/Baby to prove full-range morph fitting!
  const tf0 = performance.now();
  item.refit(malePos, 0.1, -maleMinY * 0.1);
  const tf1 = performance.now();
  const maleBox = item.geometry.boundingBox.clone();

  item.refit(babyPos, 0.1, -babyMinY * 0.1);
  const babyBox = item.geometry.boundingBox.clone();

  const posA = item.geometry.getAttribute("position").array;
  const wgtA = item.geometry.getAttribute("skinWeight").array;
  for (let i = 0; i < posA.length; i++) assert.ok(Number.isFinite(posA[i]), `NaN pos in ${meta.id}`);
  for (let i = 0; i < wgtA.length; i += 4) {
    const s = wgtA[i] + wgtA[i + 1] + wgtA[i + 2] + wgtA[i + 3];
    assert.ok(Math.abs(s - 1.0) < 1e-3, `Bad garment skin weight sum ${s} in ${meta.id}`);
  }
  assert.ok(
    babyBox.max.y < maleBox.max.y,
    `Garment ${meta.id} did not shrink for baby (baby maxY=${babyBox.max.y}, male maxY=${maleBox.max.y})`
  );

  loadedById.set(meta.id, item);
  slotCounts[meta.slot] = (slotCounts[meta.slot] || 0) + 1;
  verifiedCount++;
  if (meta.id === "outfit:male_casualsuit01" || meta.id === "hair:short01") {
    equippedItems.push(item);
  }
}
console.log(`  PASS: Verified all ${verifiedCount} CC0 wardrobe/hair assets (0 missing textures, 0 NaNs, all weights = 1.0):`);
for (const [sl, cnt] of Object.entries(slotCounts).sort()) {
  console.log(`    - ${sl.padEnd(12)}: ${cnt}`);
}

// Verify delete_verts body occlusion mask
const origIdxCount = bodyGeom.getIndex().count;
applyBodyDeleteVertsMask(bodyGeom, equippedItems);
const maskedIdxCount = bodyGeom.getIndex().count;
assert.ok(maskedIdxCount < origIdxCount, "Expected delete_verts mask to hide covered body triangles");
applyBodyDeleteVertsMask(bodyGeom, []);
assert.equal(bodyGeom.getIndex().count, origIdxCount, "Expected unequipping to restore all body triangles");
console.log(
  `\n  PASS: delete_verts body occlusion hid ${((origIdxCount - maskedIdxCount) / 3).toLocaleString()} covered triangles and restored cleanly!`
);

// Verify inter-garment sock + leggings layering (shoes02 + crude_leggings + male_casualsuit01)
const leggings = loadedById.get("bottom:crude_leggings");
const shoes02 = loadedById.get("shoes:shoes02");
const casualSuit = loadedById.get("outfit:male_casualsuit01");
assert.equal(shoes02.sockShell.hasSockShell, true);
assert.equal(shoes02.sockShell.sockVertCount, 288);

const legFullTris = leggings._originalRenderIndices.length / 3;
const sh2FullTris = shoes02._originalRenderIndices.length / 3;

// Mode 'auto' with Leggings + Sneakers -> Socks OVER Leggings (sock expanded, leggings foot+shin masked)
const refitNeeded1 = resolveWardrobeLayering(bodyGeom, [leggings, shoes02], {
  enableBodyMask: true,
  sockMode: "auto",
  neutralBasePositions: hm08.positions,
});
assert.equal(refitNeeded1, true);
assert.ok(shoes02.sockNormalOffsetDm > 0.05);
assert.equal(shoes02.geometry.getIndex().count / 3, sh2FullTris);
assert.ok(leggings.geometry.getIndex().count / 3 < legFullTris, "Expected leggings foot/lower-shin hidden under socks+shoes");
shoes02.refit(malePos, 0.1, -maleMinY * 0.1);
console.log(
  `  PASS: Auto Leggings+Sneakers -> socks cleanly OVER leggings (+${(shoes02.sockNormalOffsetDm * 10).toFixed(1)} mm cuff, ` +
    `${legFullTris - leggings.geometry.getIndex().count / 3} inner leggings tris occluded)`
);

// Mode 'hidden' (No-Show) with Leggings + Sneakers -> sock shell hidden, leggings foot hidden
resolveWardrobeLayering(bodyGeom, [leggings, shoes02], {
  enableBodyMask: true,
  sockMode: "hidden",
  neutralBasePositions: hm08.positions,
});
assert.equal(shoes02.sockNormalOffsetDm, 0);
assert.ok(shoes02.geometry.getIndex().count / 3 < sh2FullTris, "Expected sock shell tris hidden in No-Show mode");
assert.ok(leggings.geometry.getIndex().count / 3 < legFullTris, "Expected leggings foot tris hidden inside shoe");
console.log(
  `  PASS: No-Show Leggings+Sneakers -> hid ${sh2FullTris - shoes02.geometry.getIndex().count / 3} sock tris & ` +
    `${legFullTris - leggings.geometry.getIndex().count / 3} leggings foot tris`
);

// Mode 'auto' with Casual Suit + Sneakers -> socks hidden under trousers
resolveWardrobeLayering(bodyGeom, [casualSuit, shoes02], {
  enableBodyMask: true,
  sockMode: "auto",
  neutralBasePositions: hm08.positions,
});
assert.ok(shoes02.geometry.getIndex().count / 3 < sh2FullTris, "Expected shin socks hidden under trousers in auto mode");
console.log("  PASS: Auto CasualSuit+Sneakers -> shin socks hidden cleanly under jeans");

// Standalone socks + leggings + sneakers layering check (if knee-high socks present)
const highSocks = loadedById.get("socks:crude_high_socks");
if (highSocks) {
  resolveWardrobeLayering(bodyGeom, [leggings, highSocks, shoes02], {
    enableBodyMask: true,
    sockMode: "auto",
    neutralBasePositions: hm08.positions,
  });
  assert.ok(highSocks.sockNormalOffsetDm > 0.04, "Expected standalone socks expanded cleanly over leggings");
  assert.ok(shoes02.geometry.getIndex().count / 3 < sh2FullTris, "Expected built-in shoe socks hidden when standalone socks worn");
  console.log("  PASS: Standalone Knee-High Socks + Leggings + Sneakers layered cleanly with zero double-sock clipping");
}

// Verify auto delete_verts synthesis on 0-delete_verts opaque sweater + top/bottom waist tucking
const fishermanSweater = loadedById.get("top:toigo_fisherman_sweater");
const tieredSkirt = loadedById.get("bottom:toigo_tiered_skirt");
if (fishermanSweater && tieredSkirt) {
  assert.equal(fishermanSweater.mhclo.deleteVerts.length, 0);
  const autoDv = getEffectiveDeleteVerts(fishermanSweater, bodyGeom, hm08.positions);
  assert.ok(autoDv.length > 2000, `Expected synthesized delete_verts on Fisherman Sweater, got ${autoDv.length}`);
  const fullSwTris = fishermanSweater._originalRenderIndices.length / 3;
  const needWaistRefit = resolveWardrobeLayering(bodyGeom, [fishermanSweater, tieredSkirt], {
    enableBodyMask: true,
    topBottomMode: "auto",
    neutralBasePositions: hm08.positions,
  });
  assert.equal(needWaistRefit, true);
  assert.ok(fishermanSweater.waistOffsetConfig && fishermanSweater.waistOffsetConfig.offsetDm < 0);
  assert.ok(fishermanSweater.geometry.getIndex().count / 3 < fullSwTris);
  fishermanSweater.refit(malePos, 0.1, -maleMinY * 0.1);
  console.log(
    `  PASS: Fisherman Sweater auto-synthesized ${autoDv.length} delete_verts & tucked cleanly under Tiered Skirt ` +
      `(${fullSwTris - fishermanSweater.geometry.getIndex().count / 3} buried hem tris occluded)`
  );
}

// Verify 4-bone Waving Hello pose engages clavicle.R + shoulder01.R + upperarm01.R + upperarm02.R
const wavePose = createDefaultPoseState();
wavePose.preset = "Waving Hello";
rig.applyPose(wavePose);
for (const bName of ["clavicle.R", "shoulder01.R", "upperarm01.R", "upperarm02.R"]) {
  const q = rig.bonesByName.get(bName).quaternion;
  const angleDeg = (2 * Math.acos(Math.min(1, Math.abs(q.w))) * 180) / Math.PI;
  assert.ok(angleDeg > 5, `Expected ${bName} to participate in 4-bone shoulder rhythm (got ${angleDeg.toFixed(1)}°)`);
}
console.log("  PASS: Waving Hello distributes arm raise smoothly across all 4 shoulder chain bones");

console.log("\nALL RIG & WARDROBE CHECKS PASSED 100%!");
