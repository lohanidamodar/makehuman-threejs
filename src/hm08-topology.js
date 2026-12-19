/**
 * Reverse-Engineered MakeHuman HM08 Exact Topology & Geometry Reconstruction Engine.
 *
 * Framework-agnostic pure ES module (zero runtime dependencies, 100% synchronous).
 * Reconstructs MakeHuman's CC0 HM08 base mesh with 0.0000 coordinate error and
 * 100% identical quad topology, vertex indices, UV seams, mirror symmetry, groups,
 * skeletal joint cubes, and anatomical dimension landmarks.
 */

import {
  HM08_BLUEPRINT_B64,
  HM08_CONFIG,
  HM08_DEFAULT_RIG_BONES,
  HM08_GROUP_NAMES,
  HM08_META,
  HM08_VERTEX_GROUP_NAMES,
} from "./hm08-blueprint.js";
import { decodeBase64, inflateRaw } from "./inflate.js";

/** Predefined anatomical preset group filters */
export const HM08_PRESETS = Object.freeze({
  body: Object.freeze(["body"]),
  anatomy: Object.freeze([
    "body",
    "helper-l-eye",
    "helper-r-eye",
    "helper-l-eyelashes-1",
    "helper-l-eyelashes-2",
    "helper-r-eyelashes-1",
    "helper-r-eyelashes-2",
    "helper-upper-teeth",
    "helper-lower-teeth",
    "helper-tongue",
  ]),
  bodyAndClothesHelpers: Object.freeze([
    "body",
    "helper-tights",
    "helper-skirt",
    "helper-hair",
    "helper-genital",
  ]),
  full: null, // all 139 groups
});

/** Fast stateful reader for unsigned/zigzag varints inside a Uint8Array */
class BinaryReader {
  constructor(bytes, offset = 0) {
    this.bytes = bytes;
    this.pos = offset;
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
    // Exact zigzag decode safe for up to 53-bit integers
    return (u & 1) === 0 ? u / 2 : -((u + 1) / 2);
  }

  readUvarints(count) {
    const out = new Int32Array(count);
    for (let i = 0; i < count; i++) out[i] = this.readUvarint();
    return out;
  }

  readSvarints(count) {
    const out = new Int32Array(count);
    for (let i = 0; i < count; i++) out[i] = this.readSvarint();
    return out;
  }

  readBytes(count) {
    const slice = this.bytes.subarray(this.pos, this.pos + count);
    this.pos += count;
    return slice;
  }
}

/**
 * Build deterministic CSR (Compressed Sparse Row) quad-corner adjacency in ascending face order.
 * For each quad (c0, c1, c2, c3), corner c_k gets triple (c_{k+1}, c_{k+2}, c_{k+3}).
 */
function buildQuadCornerCSR(indices, quadCount, nodeCount) {
  const counts = new Int32Array(nodeCount);
  const totalCorners = quadCount * 4;
  for (let i = 0; i < totalCorners; i++) {
    counts[indices[i]]++;
  }

  const offsets = new Int32Array(nodeCount + 1);
  for (let i = 0; i < nodeCount; i++) {
    offsets[i + 1] = offsets[i] + counts[i];
  }

  const cursor = new Int32Array(offsets.subarray(0, nodeCount));
  const triples = new Uint16Array(totalCorners * 3);

  for (let fi = 0; fi < quadCount; fi++) {
    const base = fi * 4;
    const c0 = indices[base];
    const c1 = indices[base + 1];
    const c2 = indices[base + 2];
    const c3 = indices[base + 3];

    let slot = cursor[c0]++ * 3;
    triples[slot] = c1;
    triples[slot + 1] = c2;
    triples[slot + 2] = c3;

    slot = cursor[c1]++ * 3;
    triples[slot] = c2;
    triples[slot + 1] = c3;
    triples[slot + 2] = c0;

    slot = cursor[c2]++ * 3;
    triples[slot] = c3;
    triples[slot + 1] = c0;
    triples[slot + 2] = c1;

    slot = cursor[c3]++ * 3;
    triples[slot] = c0;
    triples[slot + 1] = c1;
    triples[slot + 2] = c2;
  }

  return { offsets, triples };
}

/**
 * Stage 2: Decode RLE bilateral mirror map for all 19,158 vertices.
 */
function decodeMirrorMap(sectionBytes, vertexCount) {
  const r = new BinaryReader(sectionBytes);
  const numRuns = r.readUvarint();
  const deltas = r.readSvarints(numRuns);
  const lengths = r.readUvarints(numRuns);

  const mirrorMap = new Uint16Array(vertexCount);
  const isCanon = new Uint8Array(vertexCount);
  let vi = 0;
  for (let run = 0; run < numRuns; run++) {
    const d = deltas[run];
    const len = lengths[run];
    for (let k = 0; k < len; k++) {
      const target = vi + d;
      mirrorMap[vi] = target;
      if (vi <= target) isCanon[vi] = 1;
      vi++;
    }
  }
  return { mirrorMap, isCanon };
}

/**
 * Stage 3: Decode 9,273 canonical quads and procedurally synthesize all 9,213 mirrored quads
 * using Blender's exact Mirror Modifier winding operator: (m[a], m[d], m[c], m[b]) rotated by rot.
 */
function decodeAndSynthesizeQuads(sectionBytes, quadCount, mirrorMap) {
  const r = new BinaryReader(sectionBytes);
  const cf = r.readUvarint();
  const fiDeltas = r.readUvarints(cf);
  const mfiDeltas = r.readSvarints(cf);
  const rotPacked = r.readBytes((cf + 3) >> 2);
  const q0d = r.readSvarints(cf);
  const q1d = r.readSvarints(cf);
  const q2d = r.readSvarints(cf);
  const q3d = r.readSvarints(cf);

  const quads = new Uint16Array(quadCount * 4);
  const revBuf = new Uint16Array(4);

  let fi = 0;
  let mfi = 0;
  let prevV0 = 0;

  for (let i = 0; i < cf; i++) {
    fi += fiDeltas[i];
    mfi += mfiDeltas[i];

    const v0 = prevV0 + q0d[i];
    const v1 = v0 + q1d[i];
    const v2 = v1 + q2d[i];
    const v3 = v2 + q3d[i];
    prevV0 = v0;

    const dst = fi * 4;
    quads[dst] = v0;
    quads[dst + 1] = v1;
    quads[dst + 2] = v2;
    quads[dst + 3] = v3;

    if (mfi !== fi) {
      // Exact mirror winding reversal keeping index 0 anchored, then cyclic shift
      revBuf[0] = mirrorMap[v0];
      revBuf[1] = mirrorMap[v3];
      revBuf[2] = mirrorMap[v2];
      revBuf[3] = mirrorMap[v1];

      const rot = (rotPacked[i >> 2] >> ((i & 3) * 2)) & 3;
      const mdst = mfi * 4;
      quads[mdst] = revBuf[rot];
      quads[mdst + 1] = revBuf[(rot + 1) & 3];
      quads[mdst + 2] = revBuf[(rot + 2) & 3];
      quads[mdst + 3] = revBuf[(rot + 3) & 3];
    }
  }

  return quads;
}

/**
 * Stage 4: Reconstruct exact 3D canonical vertices via BFS quad-parallelogram prediction
 * P_pred(d) = P(a) + P(c) - P(b), then synthesize all 9,402 mirrored vertices via X-reflection.
 */
function reconstructVertices(sectionBytes, vertexCount, canonCount, quads, quadCount, mirrorMap, isCanon) {
  const r = new BinaryReader(sectionBytes);
  const rx = r.readSvarints(canonCount);
  const ry = r.readSvarints(canonCount);
  const rz = r.readSvarints(canonCount);

  const { offsets, triples } = buildQuadCornerCSR(quads, quadCount, vertexCount);

  const posInt = new Int32Array(vertexCount * 3);
  const visited = new Uint8Array(vertexCount);
  const queue = new Int32Array(canonCount);

  let resIdx = 0;
  let parallelogramCount = 0;
  let edgeDeltaCount = 0;
  let rootCount = 0;

  for (let start = 0; start < vertexCount; start++) {
    if (!isCanon[start] || visited[start]) continue;

    visited[start] = 1;
    let qHead = 0;
    let qTail = 0;
    queue[qTail++] = start;
    rootCount++;

    const s3 = start * 3;
    posInt[s3] = rx[resIdx];
    posInt[s3 + 1] = ry[resIdx];
    posInt[s3 + 2] = rz[resIdx];
    resIdx++;

    while (qHead < qTail) {
      const u = queue[qHead++];
      const uStart = offsets[u];
      const uEnd = offsets[u + 1];

      for (let e = uStart; e < uEnd; e++) {
        const t3 = e * 3;
        const a = triples[t3];
        const c = triples[t3 + 2];

        for (let step = 0; step < 2; step++) {
          const nxt = step === 0 ? a : c;
          if (!isCanon[nxt] || visited[nxt]) continue;

          // Check if any incident quad has its other 3 corners already reconstructed
          let px = 0;
          let py = 0;
          let pz = 0;
          let foundParallelogram = false;

          const nStart = offsets[nxt];
          const nEnd = offsets[nxt + 1];
          for (let ne = nStart; ne < nEnd; ne++) {
            const nt3 = ne * 3;
            const qa = triples[nt3];
            const qb = triples[nt3 + 1];
            const qc = triples[nt3 + 2];
            if (visited[qa] && visited[qb] && visited[qc]) {
              const qa3 = qa * 3;
              const qb3 = qb * 3;
              const qc3 = qc * 3;
              px = posInt[qa3] + posInt[qc3] - posInt[qb3];
              py = posInt[qa3 + 1] + posInt[qc3 + 1] - posInt[qb3 + 1];
              pz = posInt[qa3 + 2] + posInt[qc3 + 2] - posInt[qb3 + 2];
              foundParallelogram = true;
              parallelogramCount++;
              break;
            }
          }

          if (!foundParallelogram) {
            const u3 = u * 3;
            px = posInt[u3];
            py = posInt[u3 + 1];
            pz = posInt[u3 + 2];
            edgeDeltaCount++;
          }

          const n3 = nxt * 3;
          posInt[n3] = px + rx[resIdx];
          posInt[n3 + 1] = py + ry[resIdx];
          posInt[n3 + 2] = pz + rz[resIdx];
          resIdx++;

          visited[nxt] = 1;
          queue[qTail++] = nxt;
        }
      }
    }
  }

  // Procedurally synthesize the exact mirrored half (-x, y, z)
  const mirrorSide = new Array(vertexCount);
  const positions = new Float32Array(vertexCount * 3);
  const invScale = 1 / HM08_META.vertexScale;

  for (let i = 0; i < vertexCount; i++) {
    const i3 = i * 3;
    if (!isCanon[i]) {
      const src3 = mirrorMap[i] * 3;
      posInt[i3] = -posInt[src3];
      posInt[i3 + 1] = posInt[src3 + 1];
      posInt[i3 + 2] = posInt[src3 + 2];
    }
    const xi = posInt[i3];
    mirrorSide[i] = xi === 0 ? "m" : xi < 0 ? "r" : "l";
    positions[i3] = xi * invScale;
    positions[i3 + 1] = posInt[i3 + 1] * invScale;
    positions[i3 + 2] = posInt[i3 + 2] * invScale;
  }

  return {
    positionsInt: posInt,
    positions,
    mirrorSide,
    predictionStats: { parallelogramCount, edgeDeltaCount, rootCount },
  };
}

/**
 * Stage 5a: Decode face-corner UV indices from per-vertex primary UVs + sparse seam overrides.
 */
function decodeFaceUvs(sectionBytes, vertexCount, quads, quadCount) {
  const r = new BinaryReader(sectionBytes);
  const primDeltas = r.readSvarints(vertexCount);
  const primaryVt = new Uint16Array(vertexCount);
  let acc = 0;
  for (let i = 0; i < vertexCount; i++) {
    acc += primDeltas[i];
    primaryVt[i] = acc;
  }

  const totalCorners = quadCount * 4;
  const faceUvs = new Uint16Array(totalCorners);
  for (let ci = 0; ci < totalCorners; ci++) {
    faceUvs[ci] = primaryVt[quads[ci]];
  }

  const seamCount = r.readUvarint();
  const seamCiDeltas = r.readUvarints(seamCount);
  const seamVtDeltas = r.readSvarints(seamCount);

  let ci = 0;
  for (let s = 0; s < seamCount; s++) {
    ci += seamCiDeltas[s];
    const vi = quads[ci];
    faceUvs[ci] = primaryVt[vi] + seamVtDeltas[s];
  }

  return { faceUvs, primaryVt, seamOverrideCount: seamCount };
}

/**
 * Stage 5b: Reconstruct exact 2D UV coordinates via BFS UV-quad parallelogram prediction.
 */
function reconstructUvs(sectionBytes, uvCount, faceUvs, quadCount) {
  const r = new BinaryReader(sectionBytes);
  const ru = r.readSvarints(uvCount);
  const rv = r.readSvarints(uvCount);

  const { offsets, triples } = buildQuadCornerCSR(faceUvs, quadCount, uvCount);

  const uvsInt = new Int32Array(uvCount * 2);
  const visited = new Uint8Array(uvCount);
  const queue = new Int32Array(uvCount);

  let resIdx = 0;
  let parallelogramCount = 0;
  let edgeDeltaCount = 0;
  let rootCount = 0;

  for (let start = 0; start < uvCount; start++) {
    if (visited[start]) continue;

    visited[start] = 1;
    let qHead = 0;
    let qTail = 0;
    queue[qTail++] = start;
    rootCount++;

    const s2 = start * 2;
    uvsInt[s2] = ru[resIdx];
    uvsInt[s2 + 1] = rv[resIdx];
    resIdx++;

    while (qHead < qTail) {
      const u = queue[qHead++];
      const uStart = offsets[u];
      const uEnd = offsets[u + 1];

      for (let e = uStart; e < uEnd; e++) {
        const t3 = e * 3;
        const a = triples[t3];
        const c = triples[t3 + 2];

        for (let step = 0; step < 2; step++) {
          const nxt = step === 0 ? a : c;
          if (visited[nxt]) continue;

          let pu = 0;
          let pv = 0;
          let foundParallelogram = false;

          const nStart = offsets[nxt];
          const nEnd = offsets[nxt + 1];
          for (let ne = nStart; ne < nEnd; ne++) {
            const nt3 = ne * 3;
            const qa = triples[nt3];
            const qb = triples[nt3 + 1];
            const qc = triples[nt3 + 2];
            if (visited[qa] && visited[qb] && visited[qc]) {
              const qa2 = qa * 2;
              const qb2 = qb * 2;
              const qc2 = qc * 2;
              pu = uvsInt[qa2] + uvsInt[qc2] - uvsInt[qb2];
              pv = uvsInt[qa2 + 1] + uvsInt[qc2 + 1] - uvsInt[qb2 + 1];
              foundParallelogram = true;
              parallelogramCount++;
              break;
            }
          }

          if (!foundParallelogram) {
            const u2 = u * 2;
            pu = uvsInt[u2];
            pv = uvsInt[u2 + 1];
            edgeDeltaCount++;
          }

          const n2 = nxt * 2;
          uvsInt[n2] = pu + ru[resIdx];
          uvsInt[n2 + 1] = pv + rv[resIdx];
          resIdx++;

          visited[nxt] = 1;
          queue[qTail++] = nxt;
        }
      }
    }
  }

  const uvs = new Float32Array(uvCount * 2);
  const invScale = 1 / HM08_META.uvScale;
  for (let i = 0; i < uvCount * 2; i++) {
    uvs[i] = uvsInt[i] * invScale;
  }

  return {
    uvsInt,
    uvs,
    uvPredictionStats: { parallelogramCount, edgeDeltaCount, rootCount },
  };
}

/**
 * Stage 6: Decode exact OBJ face group runs and MakeHuman vertex groups.
 */
function decodeGroupRuns(sectionBytes, quadCount) {
  const r = new BinaryReader(sectionBytes);
  const numRuns = r.readUvarint();
  const gIds = r.readUvarints(numRuns);
  const gCounts = r.readUvarints(numRuns);

  const groupRuns = new Array(numRuns);
  const faceGroupIds = new Uint16Array(quadCount);
  let cursor = 0;

  for (let i = 0; i < numRuns; i++) {
    const gid = gIds[i];
    const count = gCounts[i];
    groupRuns[i] = {
      name: HM08_GROUP_NAMES[gid],
      groupId: gid,
      startFace: cursor,
      faceCount: count,
    };
    faceGroupIds.fill(gid, cursor, cursor + count);
    cursor += count;
  }

  return { groupRuns, faceGroupIds };
}

function decodeVertexGroups(sectionBytes) {
  const r = new BinaryReader(sectionBytes);
  const numGroups = r.readUvarint();
  const vertexGroups = {};

  for (let g = 0; g < numGroups; g++) {
    const name = HM08_VERTEX_GROUP_NAMES[g];
    const numRanges = r.readUvarint();
    const ranges = new Array(numRanges);
    let prevEnd = 0;
    for (let k = 0; k < numRanges; k++) {
      const start = prevEnd + r.readUvarint();
      const end = start + r.readUvarint();
      ranges[k] = [start, end];
      prevEnd = end;
    }
    vertexGroups[name] = ranges;
  }

  return vertexGroups;
}

/**
 * Derive exact 125 skeletal joint cube centroids, bounding boxes, and vertex indices.
 */
function extractJointMetadata(positions, vertexGroups) {
  const joints = {};
  for (const name of HM08_VERTEX_GROUP_NAMES) {
    if (!name.startsWith("joint-")) continue;
    const [[start, end]] = vertexGroups[name];
    const count = end - start + 1;
    let cx = 0, cy = 0, cz = 0;
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

    for (let vi = start; vi <= end; vi++) {
      const x = positions[vi * 3];
      const y = positions[vi * 3 + 1];
      const z = positions[vi * 3 + 2];
      cx += x;
      cy += y;
      cz += z;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
    }

    joints[name] = {
      name,
      vertexRange: [start, end],
      center: [cx / count, cy / count, cz / count],
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
      size: [maxX - minX, maxY - minY, maxZ - minZ],
    };
  }
  return joints;
}

/**
 * Resolve hm08_config.json anatomical dimension landmarks to exact 3D coordinates.
 */
function extractLandmarks(positions) {
  const dims = HM08_CONFIG.dimensions;
  const result = {};

  for (const [region, anchors] of Object.entries(dims)) {
    const resolved = {};
    for (const [axisKey, vi] of Object.entries(anchors)) {
      resolved[axisKey] = {
        vertexIndex: vi,
        position: [positions[vi * 3], positions[vi * 3 + 1], positions[vi * 3 + 2]],
      };
    }
    result[region] = {
      anchors: resolved,
      spanDecimeters: {
        // hm08_config.json uses Blender Z-up keys (zmin/zmax = HM08 Y height, ymin/ymax = HM08 Z depth)
        width: Math.abs(resolved.xmax.position[0] - resolved.xmin.position[0]),
        height: Math.abs(resolved.zmax.position[1] - resolved.zmin.position[1]),
        depth: Math.abs(resolved.ymax.position[2] - resolved.ymin.position[2]),
      },
    };
  }

  return result;
}

/**
 * Resolve MakeHuman's default skeleton bones directly from reconstructed joint cubes & vertices.
 */
function extractSkeleton(positions, joints) {
  const resolveEndpoint = ([strategy, ref]) => {
    if (strategy === "C") {
      const j = joints[ref];
      return j ? [...j.center] : [0, 0, 0];
    }
    if (strategy === "V") {
      return [positions[ref * 3], positions[ref * 3 + 1], positions[ref * 3 + 2]];
    }
    if (strategy === "M") {
      let x = 0, y = 0, z = 0;
      for (let i = 0; i < ref.length; i++) {
        const vi = ref[i];
        x += positions[vi * 3];
        y += positions[vi * 3 + 1];
        z += positions[vi * 3 + 2];
      }
      const inv = 1 / ref.length;
      return [x * inv, y * inv, z * inv];
    }
    return [...ref];
  };

  return HM08_DEFAULT_RIG_BONES.map(([name, parent, headRef, tailRef]) => ({
    name,
    parent: parent || null,
    head: resolveEndpoint(headRef),
    tail: resolveEndpoint(tailRef),
    headStrategy: headRef[0],
    tailStrategy: tailRef[0],
  }));
}

let cachedFullTopology = null;

/**
 * Reconstruct the complete MakeHuman HM08 base mesh topology and data points synchronously.
 *
 * @param {object} [options]
 * @param {boolean} [options.useCache=true] - Reuse cached reconstruction across calls.
 * @returns {object} Complete exact HM08 dataset (19,158 verts, 18,486 quads, 21,334 UVs, metadata).
 */
export function generateHM08Topology(options = {}) {
  const { useCache = true } = options;
  if (useCache && cachedFullTopology) {
    return cachedFullTopology;
  }

  const compressed = decodeBase64(HM08_BLUEPRINT_B64);
  const raw = inflateRaw(compressed, HM08_META.rawPayloadBytes);

  const sections = [];
  let off = 0;
  for (const len of HM08_META.sectionByteLengths) {
    sections.push(raw.subarray(off, off + len));
    off += len;
  }

  const { vertexCount, canonicalVertexCount, quadCount, uvCount } = HM08_META;

  const { mirrorMap, isCanon } = decodeMirrorMap(sections[0], vertexCount);
  const quads = decodeAndSynthesizeQuads(sections[1], quadCount, mirrorMap);
  const { positionsInt, positions, mirrorSide, predictionStats } = reconstructVertices(
    sections[2],
    vertexCount,
    canonicalVertexCount,
    quads,
    quadCount,
    mirrorMap,
    isCanon
  );
  const { faceUvs, primaryVt, seamOverrideCount } = decodeFaceUvs(
    sections[3],
    vertexCount,
    quads,
    quadCount
  );
  const { uvsInt, uvs, uvPredictionStats } = reconstructUvs(
    sections[4],
    uvCount,
    faceUvs,
    quadCount
  );
  const { groupRuns, faceGroupIds } = decodeGroupRuns(sections[5], quadCount);
  const vertexGroups = decodeVertexGroups(sections[6]);
  const joints = extractJointMetadata(positions, vertexGroups);
  const landmarks = extractLandmarks(positions);
  const skeleton = extractSkeleton(positions, joints);

  const result = {
    meta: HM08_META,
    vertexCount,
    quadCount,
    uvCount,
    positions,
    positionsInt,
    quads,
    uvs,
    uvsInt,
    faceUvs,
    primaryVt,
    groupNames: HM08_GROUP_NAMES,
    groupRuns,
    faceGroupIds,
    vertexGroups,
    mirrorMap,
    mirrorSide,
    isCanonicalVertex: isCanon,
    joints,
    landmarks,
    skeleton,
    _rigDefs: HM08_DEFAULT_RIG_BONES,
    config: HM08_CONFIG,
    reconstructionStats: {
      vertexPrediction: predictionStats,
      uvPrediction: uvPredictionStats,
      uvSeamOverrides: seamOverrideCount,
    },
  };

  if (useCache) {
    cachedFullTopology = result;
  }
  return result;
}

/**
 * Extract topological analysis (deduplicated quad edges, vertex valences, poles,
 * Euler characteristic, boundary edges) for a subset of faces/groups or the whole mesh.
 *
 * @param {object} hm08 - Output of generateHM08Topology()
 * @param {object} [options]
 * @param {'body'|'anatomy'|'bodyAndClothesHelpers'|'full'} [options.mode='body']
 * @param {string[]|null} [options.groups=null] - Explicit list of OBJ group names (overrides mode).
 */
export function extractSubmeshTopology(hm08, options = {}) {
  const { mode = "body", groups = null } = options;
  const selectedNames = groups !== null ? groups : HM08_PRESETS[mode];
  const allowedGroupIds = selectedNames
    ? new Set(
        selectedNames
          .map((n) => hm08.groupNames.indexOf(n))
          .filter((id) => id >= 0)
      )
    : null;

  // Gather selected quad indices in original ascending order
  const selectedFaces = [];
  for (let fi = 0; fi < hm08.quadCount; fi++) {
    if (!allowedGroupIds || allowedGroupIds.has(hm08.faceGroupIds[fi])) {
      selectedFaces.push(fi);
    }
  }

  const subQuadCount = selectedFaces.length;
  const subQuads = new Uint16Array(subQuadCount * 4);
  const subFaceUvs = new Uint16Array(subQuadCount * 4);
  const subFaceGroupIds = new Uint16Array(subQuadCount);
  const usedVertexMask = new Uint8Array(hm08.vertexCount);

  // Deduplicate undirected quad edges & count face incidence per edge
  const edgeMap = new Map();
  const edgeList = [];
  const edgeIncidence = [];
  const valences = new Uint8Array(hm08.vertexCount);

  for (let i = 0; i < subQuadCount; i++) {
    const fi = selectedFaces[i];
    const src = fi * 4;
    const dst = i * 4;
    subFaceGroupIds[i] = hm08.faceGroupIds[fi];

    for (let k = 0; k < 4; k++) {
      const v = hm08.quads[src + k];
      const vt = hm08.faceUvs[src + k];
      subQuads[dst + k] = v;
      subFaceUvs[dst + k] = vt;
      usedVertexMask[v] = 1;
    }

    for (let k = 0; k < 4; k++) {
      const a = subQuads[dst + k];
      const b = subQuads[dst + ((k + 1) & 3)];
      const lo = a < b ? a : b;
      const hi = a < b ? b : a;
      const key = (lo << 16) | hi;
      let ei = edgeMap.get(key);
      if (ei === undefined) {
        ei = edgeIncidence.length;
        edgeMap.set(key, ei);
        edgeList.push(lo, hi);
        edgeIncidence.push(1);
        valences[lo]++;
        valences[hi]++;
      } else {
        edgeIncidence[ei]++;
      }
    }
  }

  let usedVertexCount = 0;
  const usedVertices = [];
  const nPoles = [];
  const ePoles = [];
  const irregularVerts = [];
  const valenceHistogram = {};

  for (let v = 0; v < hm08.vertexCount; v++) {
    if (!usedVertexMask[v]) continue;
    usedVertexCount++;
    usedVertices.push(v);
    const deg = valences[v];
    valenceHistogram[deg] = (valenceHistogram[deg] || 0) + 1;
    if (deg === 3) nPoles.push(v);
    else if (deg === 5) ePoles.push(v);
    else if (deg !== 4) irregularVerts.push(v);
  }

  let boundaryEdgeCount = 0;
  let manifoldEdgeCount = 0;
  let nonManifoldEdgeCount = 0;
  for (let i = 0; i < edgeIncidence.length; i++) {
    const inc = edgeIncidence[i];
    if (inc === 1) boundaryEdgeCount++;
    else if (inc === 2) manifoldEdgeCount++;
    else nonManifoldEdgeCount++;
  }

  const edgeCount = edgeIncidence.length;
  const eulerCharacteristic = usedVertexCount - edgeCount + subQuadCount;

  return {
    mode: groups ? "custom" : mode,
    selectedFaceIndices: Uint32Array.from(selectedFaces),
    usedVertices: Uint16Array.from(usedVertices),
    vertexCount: usedVertexCount,
    quadCount: subQuadCount,
    edgeCount,
    quads: subQuads,
    faceUvs: subFaceUvs,
    faceGroupIds: subFaceGroupIds,
    quadEdges: Uint16Array.from(edgeList),
    valences,
    poles: {
      nPoles: Uint16Array.from(nPoles),
      ePoles: Uint16Array.from(ePoles),
      other: Uint16Array.from(irregularVerts),
      valenceHistogram,
    },
    stats: {
      V: usedVertexCount,
      E: edgeCount,
      F: subQuadCount,
      eulerCharacteristic,
      boundaryEdgeCount,
      manifoldEdgeCount,
      nonManifoldEdgeCount,
      isWatertightManifold: boundaryEdgeCount === 0 && nonManifoldEdgeCount === 0,
    },
  };
}

/**
 * Expand a vertex group name from basemesh_vertex_groups.json into a flat Uint16Array of vertex indices.
 */
export function getVertexGroupIndices(hm08, groupName) {
  const ranges = hm08.vertexGroups[groupName];
  if (!ranges) return new Uint16Array(0);
  let total = 0;
  for (let i = 0; i < ranges.length; i++) {
    total += ranges[i][1] - ranges[i][0] + 1;
  }
  const out = new Uint16Array(total);
  let p = 0;
  for (let i = 0; i < ranges.length; i++) {
    const [a, b] = ranges[i];
    for (let v = a; v <= b; v++) out[p++] = v;
  }
  return out;
}

/**
 * Export reconstructed MakeHuman HM08 topology back to Wavefront .obj format.
 * When called with mode="full", reproduces every vertex, UV, group, and quad face
 * identically to MakeHuman's CC0 base.obj.
 */
export function exportHM08ToOBJ(hm08, options = {}) {
  const { mode = "full", groups = null, scale = 1.0 } = options;
  const lines = [
    "# MakeHuman HM08 Base Mesh (CC0 1.0 Universal)",
    "# Generated procedurally by reverse-engineered Three.js HM08 generator",
    "# basemesh hm08",
  ];

  const fmt4 = (n) => {
    const s = n.toFixed(4);
    return s === "-0.0000" ? "0.0000" : s;
  };
  const fmt6 = (n) => {
    const s = n.toFixed(6);
    return s === "-0.000000" ? "0.000000" : s;
  };

  if (mode === "full" && !groups) {
    for (let i = 0; i < hm08.vertexCount; i++) {
      const x = (hm08.positionsInt[i * 3] / 10000) * scale;
      const y = (hm08.positionsInt[i * 3 + 1] / 10000) * scale;
      const z = (hm08.positionsInt[i * 3 + 2] / 10000) * scale;
      lines.push(`v ${fmt4(x)} ${fmt4(y)} ${fmt4(z)}`);
    }
    for (let i = 0; i < hm08.uvCount; i++) {
      const u = hm08.uvsInt[i * 2] / 1000000;
      const v = hm08.uvsInt[i * 2 + 1] / 1000000;
      lines.push(`vt ${fmt6(u)} ${fmt6(v)}`);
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

  // Subset export with compacted 1-based vertex/UV indices
  const sub = extractSubmeshTopology(hm08, { mode, groups });
  const vRemap = new Int32Array(hm08.vertexCount).fill(-1);
  for (let i = 0; i < sub.usedVertices.length; i++) {
    const vi = sub.usedVertices[i];
    vRemap[vi] = i + 1;
    const x = (hm08.positionsInt[vi * 3] / 10000) * scale;
    const y = (hm08.positionsInt[vi * 3 + 1] / 10000) * scale;
    const z = (hm08.positionsInt[vi * 3 + 2] / 10000) * scale;
    lines.push(`v ${fmt4(x)} ${fmt4(y)} ${fmt4(z)}`);
  }

  const vtRemap = new Int32Array(hm08.uvCount).fill(-1);
  let nextVt = 1;
  for (let i = 0; i < sub.faceUvs.length; i++) {
    const vti = sub.faceUvs[i];
    if (vtRemap[vti] === -1) {
      vtRemap[vti] = nextVt++;
      const u = hm08.uvsInt[vti * 2] / 1000000;
      const v = hm08.uvsInt[vti * 2 + 1] / 1000000;
      lines.push(`vt ${fmt6(u)} ${fmt6(v)}`);
    }
  }

  lines.push("s 1");
  let lastGid = -1;
  for (let i = 0; i < sub.quadCount; i++) {
    const gid = sub.faceGroupIds[i];
    if (gid !== lastGid) {
      lines.push(`g ${hm08.groupNames[gid]}`);
      lastGid = gid;
    }
    const b = i * 4;
    lines.push(
      `f ${vRemap[sub.quads[b]]}/${vtRemap[sub.faceUvs[b]]}` +
        ` ${vRemap[sub.quads[b + 1]]}/${vtRemap[sub.faceUvs[b + 1]]}` +
        ` ${vRemap[sub.quads[b + 2]]}/${vtRemap[sub.faceUvs[b + 2]]}` +
        ` ${vRemap[sub.quads[b + 3]]}/${vtRemap[sub.faceUvs[b + 3]]}`
    );
  }
  return lines.join("\n") + "\n";
}
