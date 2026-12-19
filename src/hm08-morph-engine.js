/**
 * MakeHuman HM08 Real-Time Macro & Fine Morphing Engine for Three.js (CC0 1.0).
 *
 * Implements MakeHuman's exact piecewise-multilinear macrodetail blending math
 * (Ethnicity x Gender x Age x Muscle x Weight x Height x Proportions) plus
 * 69 official MakeHuman CC0 fine anatomical sliders, decoded from compact
 * symmetry-aware binary target packs (.mhtp).
 */

import { computeTopologicalQuadNormals } from "./createMakeHumanMesh.js";
import { inflateRaw } from "./inflate.js";

/** Fast reader for .mhtp binary target packs */
class PackReader {
  constructor(bytes) {
    this.bytes = bytes;
    this.pos = 0;
  }

  readUvarint() {
    const b = this.bytes;
    let p = this.pos;
    let val = 0;
    let shift = 0;
    while (true) {
      const byte = b[p++];
      val += (byte & 0x7f) * (shift < 28 ? 1 << shift : Math.pow(2, shift));
      if ((byte & 0x80) === 0) break;
      shift += 7;
    }
    this.pos = p;
    return val;
  }

  readSvarint() {
    const u = this.readUvarint();
    return (u & 1) === 0 ? u / 2 : -((u + 1) / 2);
  }

  readString() {
    const len = this.readUvarint();
    const slice = this.bytes.subarray(this.pos, this.pos + len);
    this.pos += len;
    if (typeof TextDecoder !== "undefined") {
      return new TextDecoder("utf-8").decode(slice);
    }
    let s = "";
    for (let i = 0; i < slice.length; i++) s += String.fromCharCode(slice[i]);
    return s;
  }

  readByte() {
    return this.bytes[this.pos++];
  }
}

/**
 * Decode a raw-deflated .mhtp binary target pack into a Map<targetKey, { indices, deltas }>.
 * Automatically expands canonical-half (flags=1) and right-only (flags=2) targets to full HM08
 * vertices using hm08.mirrorMap.
 *
 * @param {Uint8Array} compressedBytes
 * @param {Uint16Array} mirrorMap - 19,158-entry HM08 bilateral mirror map
 * @param {number} [expectedRawBytes=0]
 * @returns {Map<string, { indices: Uint16Array, deltas: Float32Array }>}
 */
export function decodeTargetPack(compressedBytes, mirrorMap, expectedRawBytes = 0) {
  const raw = inflateRaw(compressedBytes, expectedRawBytes);
  const r = new PackReader(raw);
  const targetCount = r.readUvarint();
  const invScale = 1 / 1000;
  const targets = new Map();

  for (let t = 0; t < targetCount; t++) {
    const key = r.readString();
    const flags = r.readByte();
    const count = r.readUvarint();

    const rawIdx = new Uint16Array(count);
    const rawDx = new Int32Array(count);
    const rawDy = new Int32Array(count);
    const rawDz = new Int32Array(count);

    let vi = 0;
    for (let i = 0; i < count; i++) {
      vi += r.readUvarint();
      rawIdx[i] = vi;
    }
    let px = 0;
    for (let i = 0; i < count; i++) {
      px += r.readSvarint();
      rawDx[i] = px;
    }
    let py = 0;
    for (let i = 0; i < count; i++) {
      py += r.readSvarint();
      rawDy[i] = py;
    }
    let pz = 0;
    for (let i = 0; i < count; i++) {
      pz += r.readSvarint();
      rawDz[i] = pz;
    }

    if (flags === 0) {
      const deltas = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        deltas[i * 3] = rawDx[i] * invScale;
        deltas[i * 3 + 1] = rawDy[i] * invScale;
        deltas[i * 3 + 2] = rawDz[i] * invScale;
      }
      targets.set(key, { indices: rawIdx, deltas });
    } else {
      // flags === 1 (canonical half) or flags === 2 (right-only r-* -> mirror to L)
      // Count expanded size first
      let expandedCount = count;
      for (let i = 0; i < count; i++) {
        const v = rawIdx[i];
        if (mirrorMap[v] !== v) expandedCount++;
      }
      const indices = new Uint16Array(expandedCount);
      const deltas = new Float32Array(expandedCount * 3);
      let out = 0;
      for (let i = 0; i < count; i++) {
        const v = rawIdx[i];
        const dx = rawDx[i] * invScale;
        const dy = rawDy[i] * invScale;
        const dz = rawDz[i] * invScale;

        indices[out] = v;
        deltas[out * 3] = dx;
        deltas[out * 3 + 1] = dy;
        deltas[out * 3 + 2] = dz;
        out++;

        const mv = mirrorMap[v];
        if (mv !== v) {
          indices[out] = mv;
          deltas[out * 3] = -dx;
          deltas[out * 3 + 1] = dy;
          deltas[out * 3 + 2] = dz;
          out++;
        }
      }
      targets.set(key, { indices, deltas });
    }
  }

  return targets;
}

/**
 * Compute MakeHuman's piecewise-linear axis weights for a scalar macro parameter.
 */
function computeAgeWeights(age) {
  const a = Math.max(0, Math.min(1, age));
  if (a <= 0.1875) {
    const t = a / 0.1875;
    return [
      ["baby", 1 - t],
      ["child", t],
    ];
  }
  if (a <= 0.5) {
    const t = (a - 0.1875) / (0.5 - 0.1875);
    return [
      ["child", 1 - t],
      ["young", t],
    ];
  }
  const t = (a - 0.5) / 0.5;
  return [
    ["young", 1 - t],
    ["old", t],
  ];
}

function computeTriStateWeights(val, lowTag, midTag, highTag) {
  const v = Math.max(0, Math.min(1, val));
  if (v <= 0.5) {
    const t = v / 0.5;
    return [
      [lowTag, 1 - t],
      [midTag, t],
    ];
  }
  const t = (v - 0.5) / 0.5;
  return [
    [midTag, 1 - t],
    [highTag, t],
  ];
}

/** Map MakeHuman normalized age [0..1] to approximate human years (1..90) */
export function ageSliderToYears(age) {
  const a = Math.max(0, Math.min(1, age));
  if (a <= 0.1875) return Math.round(1 + (a / 0.1875) * 9); // 1 .. 10 yrs
  if (a <= 0.5) return Math.round(10 + ((a - 0.1875) / 0.3125) * 15); // 10 .. 25 yrs
  return Math.round(25 + ((a - 0.5) / 0.5) * 65); // 25 .. 90 yrs
}

/** Default MakeHuman character parameters */
export function createDefaultMorphState() {
  return {
    macroEnabled: true,
    macro: {
      gender: 0.5, // 0 = female, 1 = male
      age: 0.5, // 0 = baby, 0.1875 = child, 0.5 = young adult (25), 1 = old (90)
      muscle: 0.5, // 0 = min, 0.5 = avg, 1 = max
      weight: 0.5, // 0 = slender, 0.5 = avg, 1 = heavy
      height: 0.5, // 0 = short, 0.5 = avg, 1 = tall
      proportions: 0.5, // 0 = uncommon, 0.5 = avg, 1 = ideal
      african: 1 / 3,
      asian: 1 / 3,
      caucasian: 1 / 3,
    },
    fine: {}, // sliderId -> number (-1..1 for bipolar, 0..1 for unipolar)
  };
}

/** Curated MakeHuman character presets */
export const MAKEHUMAN_PRESETS = Object.freeze({
  "Neutral Base (Raw base.obj)": {
    macroEnabled: false,
    macro: {
      gender: 0.5,
      age: 0.5,
      muscle: 0.5,
      weight: 0.5,
      height: 0.5,
      proportions: 0.5,
      african: 1 / 3,
      asian: 1 / 3,
      caucasian: 1 / 3,
    },
    fine: {},
  },
  "MakeHuman Default Adult": {
    macroEnabled: true,
    macro: {
      gender: 0.5,
      age: 0.5,
      muscle: 0.5,
      weight: 0.5,
      height: 0.5,
      proportions: 0.5,
      african: 1 / 3,
      asian: 1 / 3,
      caucasian: 1 / 3,
    },
    fine: {},
  },
  "Athletic Male": {
    macroEnabled: true,
    macro: {
      gender: 1.0,
      age: 0.52,
      muscle: 0.85,
      weight: 0.48,
      height: 0.57,
      proportions: 0.72,
      african: 0.15,
      asian: 0.15,
      caucasian: 0.7,
    },
    fine: {
      "measure-shoulder-dist-decr-incr": 0.25,
      "torso-vshape-decr-incr": 0.35,
      "chin-width-decr-incr": 0.2,
      "chin-prominent-decr-incr": 0.15,
    },
  },
  "Slender Female": {
    macroEnabled: true,
    macro: {
      gender: 0.0,
      age: 0.48,
      muscle: 0.42,
      weight: 0.38,
      height: 0.54,
      proportions: 0.75,
      african: 0.1,
      asian: 0.3,
      caucasian: 0.6,
    },
    fine: {
      "measure-waist-circ-decr-incr": -0.2,
      "cheek-bones-decr-incr": 0.2,
      "eye-scale-decr-incr": 0.15,
      "mouth-lowerlip-volume-decr-incr": 0.15,
    },
  },
  "Heavyweight Lifter": {
    macroEnabled: true,
    macro: {
      gender: 1.0,
      age: 0.58,
      muscle: 1.0,
      weight: 0.82,
      height: 0.63,
      proportions: 0.58,
      african: 0.55,
      asian: 0.1,
      caucasian: 0.35,
    },
    fine: {
      "torso-muscle-pectoral-decr-incr": 0.5,
      "upperarm-shoulder-muscle-decr-incr": 0.5,
      "upperarm-muscle-decr-incr": 0.45,
      "upperleg-muscle-decr-incr": 0.45,
      "measure-neck-circ-decr-incr": 0.35,
    },
  },
  "Young Child (~7 yrs)": {
    macroEnabled: true,
    macro: {
      gender: 0.5,
      age: 0.16,
      muscle: 0.45,
      weight: 0.48,
      height: 0.5,
      proportions: 0.5,
      african: 0.2,
      asian: 0.4,
      caucasian: 0.4,
    },
    fine: {},
  },
  "Toddler / Baby": {
    macroEnabled: true,
    macro: {
      gender: 0.5,
      age: 0.02,
      muscle: 0.45,
      weight: 0.55,
      height: 0.5,
      proportions: 0.5,
      african: 1 / 3,
      asian: 1 / 3,
      caucasian: 1 / 3,
    },
    fine: {},
  },
  "Elderly Woman (~78 yrs)": {
    macroEnabled: true,
    macro: {
      gender: 0.0,
      age: 0.92,
      muscle: 0.32,
      weight: 0.52,
      height: 0.38,
      proportions: 0.45,
      african: 0.1,
      asian: 0.2,
      caucasian: 0.7,
    },
    fine: {
      "mouth-angles-down-up": 0.2,
    },
  },
  "Elderly Man (~80 yrs)": {
    macroEnabled: true,
    macro: {
      gender: 1.0,
      age: 0.94,
      muscle: 0.35,
      weight: 0.56,
      height: 0.45,
      proportions: 0.45,
      african: 0.25,
      asian: 0.25,
      caucasian: 0.5,
    },
    fine: {
      "ear-scale-decr-incr": 0.2,
      "nose-scale-vert-decr-incr": 0.15,
    },
  },
});

/**
 * Stateful MakeHuman Morph Engine bound to an HM08 topology & Three.js BufferGeometry.
 */
export class MakeHumanMorphEngine {
  /**
   * @param {object} hm08Topology - Full output of generateHM08Topology()
   * @param {object} manifest - Loaded data/target-packs/manifest.json
   */
  constructor(hm08Topology, manifest) {
    this.hm08 = hm08Topology;
    this.manifest = manifest;
    this.targets = new Map();
    this.loadedPacks = new Set();
    this.slidersById = new Map();
    for (const s of manifest.sliders) {
      this.slidersById.set(s.id, s);
    }

    // Reusable working buffer (HM08 decimeters)
    this.positions = new Float32Array(hm08Topology.positions);
    this.lastActiveTargetCount = 0;
    this.lastEvalMs = 0;
    this.lastMinBodyY = -8.1676;
  }

  /**
   * Load a decoded binary target pack into this engine.
   */
  addPackBytes(packName, compressedBytes) {
    if (this.loadedPacks.has(packName)) return;
    const expectedRaw = this.manifest.packs[packName]?.rawBytes || 0;
    const map = decodeTargetPack(compressedBytes, this.hm08.mirrorMap, expectedRaw);
    for (const [k, v] of map.entries()) {
      this.targets.set(k, v);
    }
    this.loadedPacks.add(packName);
  }

  /**
   * Fetch and load one or more binary packs from a base URL (browser usage).
   */
  async loadPacksFromURL(baseUrl, packNames = ["macro", "face", "torso", "limbs"]) {
    const base = baseUrl.endsWith("/") ? baseUrl : baseUrl + "/";
    await Promise.all(
      packNames.map(async (name) => {
        if (this.loadedPacks.has(name)) return;
        const meta = this.manifest.packs[name];
        if (!meta) return;
        const resp = await fetch(`${base}${meta.file}`);
        if (!resp.ok) throw new Error(`Failed to fetch target pack ${meta.file}: ${resp.status}`);
        const buf = new Uint8Array(await resp.arrayBuffer());
        this.addPackBytes(name, buf);
      })
    );
  }

  /**
   * Compute all active (targetKey, weight) pairs for the given morph state.
   */
  computeTargetWeights(state) {
    const active = [];
    const eps = 1e-4;

    if (state.macroEnabled) {
      const m = state.macro;
      const gWeights = [
        ["female", Math.max(0, Math.min(1, 1 - m.gender))],
        ["male", Math.max(0, Math.min(1, m.gender))],
      ].filter(([, w]) => w > eps);

      const aWeights = computeAgeWeights(m.age).filter(([, w]) => w > eps);
      const mWeights = computeTriStateWeights(
        m.muscle,
        "minmuscle",
        "averagemuscle",
        "maxmuscle"
      ).filter(([, w]) => w > eps);
      const wWeights = computeTriStateWeights(
        m.weight,
        "minweight",
        "averageweight",
        "maxweight"
      ).filter(([, w]) => w > eps);

      // Normalize ethnicity weights to sum to 1
      let rAf = Math.max(0, m.african);
      let rAs = Math.max(0, m.asian);
      let rCa = Math.max(0, m.caucasian);
      const rSum = rAf + rAs + rCa;
      if (rSum > eps) {
        rAf /= rSum;
        rAs /= rSum;
        rCa /= rSum;
      } else {
        rAf = rAs = rCa = 1 / 3;
      }
      const rWeights = [
        ["african", rAf],
        ["asian", rAs],
        ["caucasian", rCa],
      ].filter(([, w]) => w > eps);

      // 1. Race x Gender x Age
      for (const [race, wr] of rWeights) {
        for (const [gTag, wg] of gWeights) {
          for (const [aTag, wa] of aWeights) {
            const w = wr * wg * wa;
            if (w > eps) active.push([`${race}-${gTag}-${aTag}`, w]);
          }
        }
      }

      // 2. Gender x Age x Muscle x Weight
      for (const [gTag, wg] of gWeights) {
        for (const [aTag, wa] of aWeights) {
          for (const [mTag, wm] of mWeights) {
            for (const [wTag, ww] of wWeights) {
              if (mTag === "averagemuscle" && wTag === "averageweight") continue;
              const w = wg * wa * wm * ww;
              if (w > eps) {
                active.push([`universal-${gTag}-${aTag}-${mTag}-${wTag}`, w]);
              }
            }
          }
        }
      }

      // 3. Height (Gender x Age x Height)
      const hDiff = m.height - 0.5;
      if (Math.abs(hDiff) > eps) {
        const hTag = hDiff < 0 ? "minheight" : "maxheight";
        const wh = Math.abs(hDiff) * 2;
        for (const [gTag, wg] of gWeights) {
          for (const [aTag, wa] of aWeights) {
            const w = wg * wa * wh;
            if (w > eps) active.push([`height/${gTag}-${aTag}-${hTag}`, w]);
          }
        }
      }

      // 4. Proportions (Gender x Age x Proportions; MakeHuman skips baby proportions)
      const pDiff = m.proportions - 0.5;
      if (Math.abs(pDiff) > eps) {
        const pTag = pDiff < 0 ? "uncommonproportions" : "idealproportions";
        const wp = Math.abs(pDiff) * 2;
        for (const [gTag, wg] of gWeights) {
          for (const [aTag, wa] of aWeights) {
            if (aTag === "baby") continue;
            const w = wg * wa * wp;
            if (w > eps) active.push([`proportions/${gTag}-${aTag}-${pTag}`, w]);
          }
        }
      }
    }

    // 5. Fine anatomical sliders
    if (state.fine) {
      for (const [sliderId, rawVal] of Object.entries(state.fine)) {
        if (!rawVal || Math.abs(rawVal) <= eps) continue;
        const spec = this.slidersById.get(sliderId);
        if (!spec) continue;
        if (rawVal > 0 && spec.pos) {
          active.push([spec.pos, rawVal]);
        } else if (rawVal < 0 && spec.neg) {
          active.push([spec.neg, -rawVal]);
        }
      }
    }

    return active;
  }

  /**
   * Evaluate morph state into this.positions (raw HM08 decimeters) without touching Three.js.
   */
  evaluatePositions(state) {
    const t0 = typeof performance !== "undefined" ? performance.now() : 0;
    const pos = this.positions;
    pos.set(this.hm08.positions);

    const active = this.computeTargetWeights(state);
    let applied = 0;

    for (let a = 0; a < active.length; a++) {
      const [key, weight] = active[a];
      const target = this.targets.get(key);
      if (!target) continue;
      applied++;
      const { indices, deltas } = target;
      const n = indices.length;
      for (let i = 0; i < n; i++) {
        const v3 = indices[i] * 3;
        const d3 = i * 3;
        pos[v3] += deltas[d3] * weight;
        pos[v3 + 1] += deltas[d3 + 1] * weight;
        pos[v3 + 2] += deltas[d3 + 2] * weight;
      }
    }

    // Track deformed feet floor (min Y over body vertices 0..13379)
    let minY = Infinity;
    for (let i = 0; i < 13380; i++) {
      const y = pos[i * 3 + 1];
      if (y < minY) minY = y;
    }
    this.lastMinBodyY = minY;
    this.lastActiveTargetCount = applied;
    this.lastEvalMs = (typeof performance !== "undefined" ? performance.now() : 0) - t0;
    return pos;
  }

  /**
   * Evaluate morph state and update a Three.js BufferGeometry + optional overlays in place!
   */
  applyToBundle(bundle, state, options = {}) {
    const { keepFeetOnGround = true } = options;
    const pos = this.evaluatePositions(state);
    const geom = bundle.geometry;
    const info = geom.userData.hm08;

    info.currentBasePositions.set(pos);
    const scale = info.scale;
    const yOffset = keepFeetOnGround ? -this.lastMinBodyY * scale : info.yOffset;
    info.yOffset = yOffset;

    // Recompute crease-free smooth normals on unsplit quad manifold
    const normals = computeTopologicalQuadNormals(
      pos,
      info.quads,
      info.quadCount,
      this.hm08.vertexCount
    );

    const posAttr = geom.getAttribute("position");
    const normAttr = geom.getAttribute("normal");
    const posArr = posAttr.array;
    const normArr = normAttr.array;
    const r2b = info.renderToBaseVertex;

    for (let ri = 0; ri < r2b.length; ri++) {
      const vi = r2b[ri];
      const r3 = ri * 3;
      const v3 = vi * 3;
      posArr[r3] = pos[v3] * scale;
      posArr[r3 + 1] = pos[v3 + 1] * scale + yOffset;
      posArr[r3 + 2] = pos[v3 + 2] * scale;
      normArr[r3] = normals[v3];
      normArr[r3 + 1] = normals[v3 + 1];
      normArr[r3 + 2] = normals[v3 + 2];
    }
    posAttr.needsUpdate = true;
    normAttr.needsUpdate = true;
    geom.computeBoundingBox();
    geom.computeBoundingSphere();

    // Update exact quad wireframe overlay if present
    if (bundle.wireframe) {
      const lineAttr = bundle.wireframe.geometry.getAttribute("position");
      const lineArr = lineAttr.array;
      const edges = info.quadEdges;
      const offset = 0.00035;
      for (let i = 0; i < edges.length; i++) {
        const vi = edges[i];
        const v3 = vi * 3;
        const o3 = i * 3;
        lineArr[o3] = pos[v3] * scale + normals[v3] * offset;
        lineArr[o3 + 1] = pos[v3 + 1] * scale + yOffset + normals[v3 + 1] * offset;
        lineArr[o3 + 2] = pos[v3 + 2] * scale + normals[v3 + 2] * offset;
      }
      lineAttr.needsUpdate = true;
    }

    // Update pole instanced spheres if present and visible
    if (bundle.poles && bundle.poles.visible) {
      this._syncInstancedGroup(bundle.poles, info.poles.nPoles, info.poles.ePoles, pos, scale, yOffset);
    }

    // Update joints & skeleton overlay if present and visible
    if (bundle.joints && bundle.joints.visible) {
      this._syncJointsOverlay(bundle.joints, pos, scale, yOffset);
    }

    // Update landmarks overlay if present and visible
    if (bundle.landmarks && bundle.landmarks.visible) {
      this._syncLandmarksOverlay(bundle.landmarks, pos, scale, yOffset);
    }

    return this.computeMeasurements();
  }

  _syncInstancedGroup(polesGroup, nPoles, ePoles, pos, scale, yOffset) {
    const updateInst = (inst, indices) => {
      if (!inst || !indices) return;
      const arr = inst.instanceMatrix.array;
      for (let i = 0; i < indices.length; i++) {
        const vi = indices[i];
        const m = i * 16;
        arr[m + 12] = pos[vi * 3] * scale;
        arr[m + 13] = pos[vi * 3 + 1] * scale + yOffset;
        arr[m + 14] = pos[vi * 3 + 2] * scale;
      }
      inst.instanceMatrix.needsUpdate = true;
    };
    updateInst(polesGroup.getObjectByName("n-poles-valence-3"), nPoles);
    updateInst(polesGroup.getObjectByName("e-poles-valence-5"), ePoles);
  }

  _syncJointsOverlay(jointsGroup, pos, scale, yOffset) {
    const jointList = Object.values(this.hm08.joints);
    const centersByName = new Map();
    const inst = jointsGroup.getObjectByName("hm08-joint-centroids");
    const matArr = inst ? inst.instanceMatrix.array : null;

    for (let i = 0; i < jointList.length; i++) {
      const j = jointList[i];
      const [start, end] = j.vertexRange;
      let cx = 0, cy = 0, cz = 0;
      const cnt = end - start + 1;
      for (let vi = start; vi <= end; vi++) {
        cx += pos[vi * 3];
        cy += pos[vi * 3 + 1];
        cz += pos[vi * 3 + 2];
      }
      cx /= cnt;
      cy /= cnt;
      cz /= cnt;
      centersByName.set(j.name, [cx, cy, cz]);
      if (matArr) {
        const m = i * 16;
        matArr[m + 12] = cx * scale;
        matArr[m + 13] = cy * scale + yOffset;
        matArr[m + 14] = cz * scale;
      }
    }
    if (inst) inst.instanceMatrix.needsUpdate = true;

    // Update skeleton bone segments
    const boneLines = jointsGroup.getObjectByName("hm08-default-skeleton");
    if (boneLines) {
      const boneArr = boneLines.geometry.getAttribute("position").array;
      const rawRig = this.hm08.config ? this.hm08.skeleton : [];
      // Re-resolve directly from HM08_DEFAULT_RIG_BONES via cached joint centers / vertices
      const rigDefs = this.hm08._rigDefs;
      if (rigDefs) {
        const resolve = ([strat, ref]) => {
          if (strat === "C") return centersByName.get(ref) || [0, 0, 0];
          if (strat === "V") return [pos[ref * 3], pos[ref * 3 + 1], pos[ref * 3 + 2]];
          if (strat === "M") {
            let x = 0, y = 0, z = 0;
            for (let k = 0; k < ref.length; k++) {
              const vi = ref[k];
              x += pos[vi * 3];
              y += pos[vi * 3 + 1];
              z += pos[vi * 3 + 2];
            }
            const inv = 1 / ref.length;
            return [x * inv, y * inv, z * inv];
          }
          return ref;
        };
        for (let i = 0; i < rigDefs.length; i++) {
          const h = resolve(rigDefs[i][2]);
          const t = resolve(rigDefs[i][3]);
          const o = i * 6;
          boneArr[o] = h[0] * scale;
          boneArr[o + 1] = h[1] * scale + yOffset;
          boneArr[o + 2] = h[2] * scale;
          boneArr[o + 3] = t[0] * scale;
          boneArr[o + 4] = t[1] * scale + yOffset;
          boneArr[o + 5] = t[2] * scale;
        }
        boneLines.geometry.getAttribute("position").needsUpdate = true;
      } else if (rawRig.length > 0) {
        // Fallback no-op if rig defs not attached
      }
    }
  }

  _syncLandmarksOverlay(landmarksGroup, pos, scale, yOffset) {
    const inst = landmarksGroup.children[0];
    if (!inst) return;
    const matArr = inst.instanceMatrix.array;
    let i = 0;
    for (const reg of Object.values(this.hm08.landmarks)) {
      for (const anchor of Object.values(reg.anchors)) {
        const vi = anchor.vertexIndex;
        const m = i * 16;
        matArr[m + 12] = pos[vi * 3] * scale;
        matArr[m + 13] = pos[vi * 3 + 1] * scale + yOffset;
        matArr[m + 14] = pos[vi * 3 + 2] * scale;
        i++;
      }
    }
    inst.instanceMatrix.needsUpdate = true;
  }

  /**
   * Compute live physical anatomical measurements (in cm) from the deformed HM08 mesh.
   */
  computeMeasurements() {
    const pos = this.positions;
    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;

    for (let i = 0; i < 13380; i++) {
      const x = pos[i * 3];
      const y = pos[i * 3 + 1];
      const z = pos[i * 3 + 2];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }

    const spanAxis = (region, axisIdx, kMin, kMax) => {
      const anchors = this.hm08.landmarks[region].anchors;
      const a = anchors[kMin].vertexIndex;
      const b = anchors[kMax].vertexIndex;
      return Math.abs(pos[b * 3 + axisIdx] - pos[a * 3 + axisIdx]) * 10; // dm -> cm
    };

    // Note: hm08_config.json uses Blender Z-up key names (zmin/zmax = HM08 Y height, ymin/ymax = HM08 Z depth)
    const heightCm = (maxY - minY) * 10;
    const headHeightCm = spanAxis("Head", 1, "zmin", "zmax");
    const torsoWidthCm = spanAxis("Torso", 0, "xmin", "xmax");
    const armSpanCm = (maxX - minX) * 10;
    const footDepthCm = spanAxis("Foot", 2, "ymin", "ymax");

    const totalInches = heightCm / 2.54;
    const feet = Math.floor(totalInches / 12);
    const inches = Math.round(totalInches - feet * 12);

    return {
      heightCm,
      heightImperial: inches === 12 ? `${feet + 1}' 0"` : `${feet}' ${inches}"`,
      headHeightCm,
      headRatio: headHeightCm > 0.1 ? heightCm / headHeightCm : 0,
      torsoWidthCm,
      armSpanCm,
      footLengthCm: footDepthCm,
      activeTargets: this.lastActiveTargetCount,
      evalMs: this.lastEvalMs,
    };
  }

  /**
   * Export the currently morphed HM08 mesh as exact Wavefront .obj (preserving exact HM08 topology!).
   */
  exportMorphedOBJ(options = {}) {
    const { mode = "body", scale = 1.0 } = options;
    const hm08 = this.hm08;
    const pos = this.positions;
    const fmt4 = (n) => {
      const s = n.toFixed(4);
      return s === "-0.0000" ? "0.0000" : s;
    };
    const fmt6 = (n) => {
      const s = n.toFixed(6);
      return s === "-0.000000" ? "0.000000" : s;
    };

    const lines = [
      "# MakeHuman HM08 Morphed Character (CC0 1.0 Universal)",
      "# Exact HM08 quad topology generated in Three.js",
      "# basemesh hm08",
    ];

    if (mode === "full") {
      for (let i = 0; i < hm08.vertexCount; i++) {
        lines.push(
          `v ${fmt4(pos[i * 3] * scale)} ${fmt4(pos[i * 3 + 1] * scale)} ${fmt4(pos[i * 3 + 2] * scale)}`
        );
      }
      for (let i = 0; i < hm08.uvCount; i++) {
        lines.push(`vt ${fmt6(hm08.uvs[i * 2])} ${fmt6(hm08.uvs[i * 2 + 1])}`);
      }
      for (let r = 0; r < hm08.groupRuns.length; r++) {
        const run = hm08.groupRuns[r];
        lines.push(`g ${run.name}`);
        if (r === 0) lines.push("s off");
        const end = run.startFace + run.faceCount;
        for (let fi = run.startFace; fi < end; fi++) {
          const b = fi * 4;
          lines.push(
            `f ${hm08.quads[b] + 1}/${hm08.faceUvs[b] + 1}` +
              ` ${hm08.quads[b + 1] + 1}/${hm08.faceUvs[b + 1] + 1}` +
              ` ${hm08.quads[b + 2] + 1}/${hm08.faceUvs[b + 2] + 1}` +
              ` ${hm08.quads[b + 3] + 1}/${hm08.faceUvs[b + 3] + 1}`
          );
        }
      }
      return lines.join("\n") + "\n";
    }

    // Body-only export (13,380 exact HM08 body verts, 13,378 exact quads)
    for (let i = 0; i < 13380; i++) {
      lines.push(
        `v ${fmt4(pos[i * 3] * scale)} ${fmt4(pos[i * 3 + 1] * scale)} ${fmt4(pos[i * 3 + 2] * scale)}`
      );
    }
    for (let i = 0; i < 14517; i++) {
      lines.push(`vt ${fmt6(hm08.uvs[i * 2])} ${fmt6(hm08.uvs[i * 2 + 1])}`);
    }
    lines.push("g body", "s off");
    for (let fi = 0; fi < 13378; fi++) {
      const b = fi * 4;
      lines.push(
        `f ${hm08.quads[b] + 1}/${hm08.faceUvs[b] + 1}` +
          ` ${hm08.quads[b + 1] + 1}/${hm08.faceUvs[b + 1] + 1}` +
          ` ${hm08.quads[b + 2] + 1}/${hm08.faceUvs[b + 2] + 1}` +
          ` ${hm08.quads[b + 3] + 1}/${hm08.faceUvs[b + 3] + 1}`
      );
    }
    return lines.join("\n") + "\n";
  }
}
