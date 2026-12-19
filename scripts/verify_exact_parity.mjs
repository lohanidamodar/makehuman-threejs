#!/usr/bin/env node
/**
 * Exhaustive bit-exact verification suite comparing our reverse-engineered
 * MakeHuman HM08 Three.js generator against the official CC0 source files.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

import { HM08_BLUEPRINT_B64, HM08_META } from "../src/hm08-blueprint.js";
import {
  exportHM08ToOBJ,
  extractSubmeshTopology,
  generateHM08Topology,
} from "../src/hm08-topology.js";
import { decodeBase64, inflateRaw } from "../src/inflate.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT, "data", "makehuman-hm08");

function parseOriginalObj(objPath) {
  const lines = fs.readFileSync(objPath, "utf8").split(/\r?\n/);
  const vertsInt = [];
  const uvsInt = [];
  const quads = [];
  const faceUvs = [];
  const groupRuns = [];
  const nonCommentLines = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    nonCommentLines.push(line);
    const parts = line.split(/\s+/);
    const tag = parts[0];
    if (tag === "v") {
      vertsInt.push(
        Math.round(parseFloat(parts[1]) * 10000),
        Math.round(parseFloat(parts[2]) * 10000),
        Math.round(parseFloat(parts[3]) * 10000)
      );
    } else if (tag === "vt") {
      uvsInt.push(
        Math.round(parseFloat(parts[1]) * 1000000),
        Math.round(parseFloat(parts[2]) * 1000000)
      );
    } else if (tag === "g") {
      groupRuns.push({ name: parts.slice(1).join(" "), startFace: quads.length / 4, faceCount: 0 });
    } else if (tag === "f") {
      assert.equal(parts.length, 5, "Expected pure quad face in base.obj");
      for (let k = 1; k <= 4; k++) {
        const [vs, vts] = parts[k].split("/");
        quads.push(parseInt(vs, 10) - 1);
        faceUvs.push(parseInt(vts, 10) - 1);
      }
      groupRuns[groupRuns.length - 1].faceCount++;
    }
  }
  return { vertsInt, uvsInt, quads, faceUvs, groupRuns, nonCommentLines };
}

console.log("=== 1. PURE-JS INFLATE PARITY vs NODE ZLIB ===");
const compressed = decodeBase64(HM08_BLUEPRINT_B64);
const tInf0 = performance.now();
const pureInflated = inflateRaw(compressed, HM08_META.rawPayloadBytes);
const tInf1 = performance.now();
const nodeInflated = zlib.inflateRawSync(compressed);
assert.equal(pureInflated.length, nodeInflated.length, "Inflated byte length mismatch");
for (let i = 0; i < pureInflated.length; i++) {
  if (pureInflated[i] !== nodeInflated[i]) {
    throw new Error(`Inflate byte mismatch at offset ${i}`);
  }
}
console.log(
  `  PASS: inflateRaw matched Node zlib byte-for-byte (${pureInflated.length.toLocaleString()} bytes in ${(tInf1 - tInf0).toFixed(2)} ms)`
);

console.log("\n=== 2. RECONSTRUCT FULL HM08 TOPOLOGY ===");
const tRec0 = performance.now();
const hm08 = generateHM08Topology({ useCache: false });
const tRec1 = performance.now();
console.log(
  `  Reconstructed ${hm08.vertexCount.toLocaleString()} verts, ${hm08.quadCount.toLocaleString()} quads, ${hm08.uvCount.toLocaleString()} UVs in ${(tRec1 - tRec0).toFixed(2)} ms`
);

console.log("\n=== 3. BIT-EXACT PARITY AGAINST ORIGINAL base.obj ===");
const orig = parseOriginalObj(path.join(DATA_DIR, "base.obj"));
assert.equal(hm08.vertexCount, orig.vertsInt.length / 3);
assert.equal(hm08.uvCount, orig.uvsInt.length / 2);
assert.equal(hm08.quadCount, orig.quads.length / 4);

let maxVertErr = 0;
for (let i = 0; i < orig.vertsInt.length; i++) {
  const err = Math.abs(hm08.positionsInt[i] - orig.vertsInt[i]);
  if (err > maxVertErr) maxVertErr = err;
}
assert.equal(maxVertErr, 0, `Vertex integer mismatch: maxErr=${maxVertErr}`);
console.log(`  PASS: All ${orig.vertsInt.length.toLocaleString()} vertex coordinates match 100% (max error = 0.0000 dm)`);

let maxUvErr = 0;
for (let i = 0; i < orig.uvsInt.length; i++) {
  const err = Math.abs(hm08.uvsInt[i] - orig.uvsInt[i]);
  if (err > maxUvErr) maxUvErr = err;
}
assert.equal(maxUvErr, 0, `UV integer mismatch: maxErr=${maxUvErr}`);
console.log(`  PASS: All ${orig.uvsInt.length.toLocaleString()} UV coordinates match 100% (max error = 0.000000)`);

for (let i = 0; i < orig.quads.length; i++) {
  if (hm08.quads[i] !== orig.quads[i]) {
    throw new Error(`Quad vertex mismatch at corner ${i} (face ${Math.floor(i / 4)})`);
  }
  if (hm08.faceUvs[i] !== orig.faceUvs[i]) {
    throw new Error(`Quad UV mismatch at corner ${i} (face ${Math.floor(i / 4)})`);
  }
}
console.log(`  PASS: All ${hm08.quadCount.toLocaleString()} quads (${orig.quads.length.toLocaleString()} v/vt corners) match exact face order & winding`);

assert.equal(hm08.groupRuns.length, orig.groupRuns.length);
for (let i = 0; i < orig.groupRuns.length; i++) {
  assert.equal(hm08.groupRuns[i].name, orig.groupRuns[i].name);
  assert.equal(hm08.groupRuns[i].startFace, orig.groupRuns[i].startFace);
  assert.equal(hm08.groupRuns[i].faceCount, orig.groupRuns[i].faceCount);
}
console.log(`  PASS: All ${hm08.groupRuns.length} OBJ group runs match identically`);

console.log("\n=== 4. METADATA PARITY (hm08.mirror, vertex_groups, face_to_vertex_table) ===");
const mirrorLines = fs
  .readFileSync(path.join(DATA_DIR, "hm08.mirror"), "utf8")
  .trim()
  .split(/\r?\n/);
assert.equal(mirrorLines.length, hm08.vertexCount);
for (const line of mirrorLines) {
  const [aS, bS, side] = line.trim().split(/\s+/);
  const a = parseInt(aS, 10);
  const b = parseInt(bS, 10);
  assert.equal(hm08.mirrorMap[a], b, `Mirror map mismatch at vertex ${a}`);
  assert.equal(hm08.mirrorSide[a], side, `Mirror side mismatch at vertex ${a}`);
}
console.log(`  PASS: All ${hm08.vertexCount.toLocaleString()} hm08.mirror entries match 100%`);

const origVGroups = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, "basemesh_vertex_groups.json"), "utf8")
);
assert.deepEqual(hm08.vertexGroups, origVGroups, "Vertex groups JSON mismatch");
console.log(`  PASS: All ${Object.keys(origVGroups).length} vertex groups match basemesh_vertex_groups.json 100%`);

const f2v = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, "basemesh_face_to_vertex_table.json"), "utf8")
);
assert.equal(f2v.length, hm08.quadCount);
for (let fi = 0; fi < f2v.length; fi++) {
  const row = f2v[fi];
  for (let k = 0; k < 4; k++) {
    assert.equal(hm08.quads[fi * 4 + k], row[k]);
  }
}
console.log(`  PASS: All ${f2v.length.toLocaleString()} faces match basemesh_face_to_vertex_table.json 100%`);

console.log("\n=== 5. CHARACTER-FOR-CHARACTER WAVEFRONT .OBJ ROUND-TRIP ===");
const exportedObj = exportHM08ToOBJ(hm08, { mode: "full" });
const exportedNonComment = exportedObj
  .split(/\r?\n/)
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith("#"));
assert.equal(exportedNonComment.length, orig.nonCommentLines.length);
let lineDiffs = 0;
for (let i = 0; i < orig.nonCommentLines.length; i++) {
  if (exportedNonComment[i] !== orig.nonCommentLines[i]) {
    if (lineDiffs < 5) {
      console.error(`  DIFF line ${i}: got "${exportedNonComment[i]}" vs "${orig.nonCommentLines[i]}"`);
    }
    lineDiffs++;
  }
}
assert.equal(lineDiffs, 0, `OBJ export differed on ${lineDiffs} lines`);
console.log(
  `  PASS: Re-exported OBJ matched all ${orig.nonCommentLines.length.toLocaleString()} data lines of base.obj character-for-character!`
);

console.log("\n=== 6. BODY SUB-MESH TOPOLOGICAL INVARIANTS ===");
const bodySub = extractSubmeshTopology(hm08, { mode: "body" });
assert.equal(bodySub.stats.V, 13380);
assert.equal(bodySub.stats.E, 26756);
assert.equal(bodySub.stats.F, 13378);
assert.equal(bodySub.stats.eulerCharacteristic, 2);
assert.equal(bodySub.stats.isWatertightManifold, true);
assert.equal(bodySub.poles.nPoles.length, 164);
assert.equal(bodySub.poles.ePoles.length, 156);
assert.equal(bodySub.poles.other.length, 0);
console.log(
  `  PASS: Body manifold V=${bodySub.stats.V}, E=${bodySub.stats.E}, F=${bodySub.stats.F}, chi=${bodySub.stats.eulerCharacteristic}, N-poles=${bodySub.poles.nPoles.length}, E-poles=${bodySub.poles.ePoles.length}`
);

console.log("\n=== 7. THREE.JS BUFFERGEOMETRY & MESH VERIFICATION ===");
let threeMod;
try {
  threeMod = await import("../src/createMakeHumanMesh.js");
} catch (err) {
  console.log(`  SKIP Three.js checks (install three first): ${err.message}`);
  process.exit(0);
}

const {
  createMakeHumanGeometry,
  createMakeHumanBaseMesh,
  applyBaseVertexDisplacements,
} = threeMod;

// 7a. Body with UV seam splitting (render-ready)
const bodyGeom = createMakeHumanGeometry({ mode: "body", scale: 1.0, splitUVSeams: true });
const bInfo = bodyGeom.userData.hm08;
assert.equal(bInfo.vertexCount, 13380);
assert.equal(bInfo.quadCount, 13378);
assert.equal(bInfo.edgeCount, 26756);
assert.equal(bInfo.triangleCount, 26756);
assert.equal(bodyGeom.getIndex().count, 13378 * 6);

// Check unit normals & finite values
const posA = bodyGeom.getAttribute("position").array;
const normA = bodyGeom.getAttribute("normal").array;
const uvA = bodyGeom.getAttribute("uv").array;
for (let i = 0; i < posA.length; i++) assert.ok(Number.isFinite(posA[i]));
for (let i = 0; i < uvA.length; i++) assert.ok(Number.isFinite(uvA[i]));
for (let i = 0; i < normA.length; i += 3) {
  const len = Math.hypot(normA[i], normA[i + 1], normA[i + 2]);
  assert.ok(Math.abs(len - 1) < 1e-4, `Non-unit normal length ${len}`);
}

// Compute signed volume of triangulated Three.js BufferGeometry -> must equal +54.895 dm^3!
const idxA = bodyGeom.getIndex().array;
let vol6 = 0;
for (let i = 0; i < idxA.length; i += 3) {
  const a = idxA[i] * 3, b = idxA[i + 1] * 3, c = idxA[i + 2] * 3;
  const cx = posA[b + 1] * posA[c + 2] - posA[b + 2] * posA[c + 1];
  const cy = posA[b + 2] * posA[c] - posA[b] * posA[c + 2];
  const cz = posA[b] * posA[c + 1] - posA[b + 1] * posA[c];
  vol6 += posA[a] * cx + posA[a + 1] * cy + posA[a + 2] * cz;
}
const signedVol = vol6 / 6;
assert.ok(Math.abs(signedVol - 54.895338) < 0.01, `Unexpected body volume ${signedVol}`);
console.log(
  `  PASS: Three.js Body BufferGeometry (${bInfo.renderVertexCount} seam-split render verts, ${bInfo.triangleCount} tris, outward volume = +${signedVol.toFixed(3)} dm^3)`
);

// 7b. Strict 1-to-1 HM08 vertex index mode (splitUVSeams: false)
const bodyRaw = createMakeHumanGeometry({ mode: "body", scale: 1.0, splitUVSeams: false });
assert.equal(bodyRaw.getAttribute("position").count, 13380);
for (let v = 0; v < 13380; v++) {
  assert.equal(bodyRaw.userData.hm08.renderToBaseVertex[v], v);
  assert.ok(Math.abs(bodyRaw.getAttribute("position").array[v * 3] - orig.vertsInt[v * 3] / 10000) < 1e-6);
}
console.log(`  PASS: Three.js Strict 1-to-1 Body BufferGeometry (13,380 exact indexed vertices)`);

// 7c. Full HM08 with all overlays
const fullBundle = createMakeHumanBaseMesh({
  mode: "full",
  scale: 0.1,
  centerToGround: true,
  includeQuadWireframe: true,
  includePoles: true,
  includeJoints: true,
  includeLandmarks: true,
});
assert.equal(fullBundle.topology.vertexCount, 19158);
assert.equal(fullBundle.topology.quadCount, 18486);
assert.equal(fullBundle.topology.edgeCount, 37364);
assert.equal(fullBundle.wireframe.geometry.getAttribute("position").count, 37364 * 2);
assert.equal(Object.keys(fullBundle.topology.fullTopology.joints).length, 125);
console.log(
  `  PASS: Full HM08 Three.js bundle (19,158 verts, 18,486 quads, 37,364 quad wireframe edges, 125 joints, ${fullBundle.topology.fullTopology.skeleton.length} rig bones)`
);

// 7d. Verify morph displacement updates ALL UV-seam clones identically!
const seamBaseVert = [...bodyGeom.userData.hm08.baseToRenderVertices.entries()].find(
  ([, rList]) => rList.length > 1
);
assert.ok(seamBaseVert, "Expected at least one UV-seam split vertex");
const [testVi, clones] = seamBaseVert;
const beforeX = bodyGeom.getAttribute("position").array[clones[0] * 3];
applyBaseVertexDisplacements(bodyGeom, [[testVi, 0.25, -0.1, 0.05]], { weight: 1.0 });
for (const rIdx of clones) {
  const afterX = bodyGeom.getAttribute("position").array[rIdx * 3];
  assert.ok(Math.abs(afterX - (beforeX + 0.25)) < 1e-5, "UV seam clone drifted on displacement");
}
console.log(
  `  PASS: applyBaseVertexDisplacements kept all ${clones.length} UV-seam clones welded at vertex ${testVi}`
);

console.log("\nALL VERIFICATION CHECKS PASSED 100%!");
