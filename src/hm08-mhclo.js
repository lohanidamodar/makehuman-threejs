/**
 * MakeHuman .mhclo + .obj + .mhmat Clothes & Hair Barycentric Fitting Engine for Three.js (CC0 1.0).
 *
 * Refits any MakeHuman / MPFB2 CC0 garment, hairstyle, shoe, hat, glasses, or eyebrow mesh
 * onto ANY morphed HM08 human in real time (< 0.5 ms per garment), automatically transfers
 * rig.default skeletal skinning weights via barycentric interpolation, and supports MakeHuman's
 * exact delete_verts body occlusion mask so skin never pokes through clothes.
 */

import * as THREE from "three";

/**
 * Parse a MakeHuman .mhclo file (scales, barycentric triangle bindings, delete_verts mask).
 */
export function parseMHCLO(text) {
  const lines = text.split(/\r?\n/);
  const xScale = { v0: 5399, v1: 11998, ref: 1.48 };
  const yScale = { v0: 791, v1: 881, ref: 2.33 };
  const zScale = { v0: 962, v1: 5320, ref: 1.92 };
  let name = "garment";
  let zDepth = 50;
  let objFile = "";
  let materialFile = "";

  const v0List = [];
  const v1List = [];
  const v2List = [];
  const w0List = [];
  const w1List = [];
  const w2List = [];
  const dxList = [];
  const dyList = [];
  const dzList = [];
  const deleteVerts = [];

  let section = "header";

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;

    if (line === "verts" || line.startsWith("verts ")) {
      section = "verts";
      continue;
    }
    if (line === "delete_verts" || line.startsWith("delete_verts ")) {
      section = "delete_verts";
      continue;
    }

    if (section === "header") {
      const p = line.split(/\s+/);
      const tag = p[0];
      if (tag === "name") name = p.slice(1).join(" ");
      else if (tag === "obj_file") objFile = p.slice(1).join(" ");
      else if (tag === "material") materialFile = p.slice(1).join(" ");
      else if (tag === "z_depth") zDepth = parseFloat(p[1]) || 50;
      else if (tag === "x_scale" && p.length >= 4) {
        xScale.v0 = parseInt(p[1], 10);
        xScale.v1 = parseInt(p[2], 10);
        xScale.ref = parseFloat(p[3]) || 1;
      } else if (tag === "y_scale" && p.length >= 4) {
        yScale.v0 = parseInt(p[1], 10);
        yScale.v1 = parseInt(p[2], 10);
        yScale.ref = parseFloat(p[3]) || 1;
      } else if (tag === "z_scale" && p.length >= 4) {
        zScale.v0 = parseInt(p[1], 10);
        zScale.v1 = parseInt(p[2], 10);
        zScale.ref = parseFloat(p[3]) || 1;
      }
    } else if (section === "verts") {
      const p = line.split(/\s+/);
      if (p.length >= 9) {
        const a = parseInt(p[0], 10);
        const b = parseInt(p[1], 10);
        const c = parseInt(p[2], 10);
        if (!Number.isNaN(a) && !Number.isNaN(b) && !Number.isNaN(c)) {
          v0List.push(Math.min(19157, Math.max(0, a)));
          v1List.push(Math.min(19157, Math.max(0, b)));
          v2List.push(Math.min(19157, Math.max(0, c)));
          w0List.push(parseFloat(p[3]) || 0);
          w1List.push(parseFloat(p[4]) || 0);
          w2List.push(parseFloat(p[5]) || 0);
          dxList.push(parseFloat(p[6]) || 0);
          dyList.push(parseFloat(p[7]) || 0);
          dzList.push(parseFloat(p[8]) || 0);
        }
      } else if (p.length === 1 && /^\d+$/.test(p[0])) {
        // Exact single-vertex binding
        const vi = Math.min(19157, Math.max(0, parseInt(p[0], 10)));
        v0List.push(vi);
        v1List.push(vi);
        v2List.push(vi);
        w0List.push(1);
        w1List.push(0);
        w2List.push(0);
        dxList.push(0);
        dyList.push(0);
        dzList.push(0);
      }
    } else if (section === "delete_verts") {
      // Tokens can be "1355 - 1357" or standalone "1397"
      const tokens = line.replace(/-/g, " - ").split(/\s+/).filter(Boolean);
      let i = 0;
      while (i < tokens.length) {
        if (i + 2 < tokens.length && tokens[i + 1] === "-") {
          const a = parseInt(tokens[i], 10);
          const b = parseInt(tokens[i + 2], 10);
          if (!Number.isNaN(a) && !Number.isNaN(b)) {
            const hi = Math.min(19157, b);
            for (let v = Math.max(0, a); v <= hi; v++) deleteVerts.push(v);
          }
          i += 3;
        } else {
          const v = parseInt(tokens[i], 10);
          if (!Number.isNaN(v) && v >= 0 && v < 19158) deleteVerts.push(v);
          i += 1;
        }
      }
    }
  }

  return {
    name,
    objFile,
    materialFile,
    zDepth,
    xScale,
    yScale,
    zScale,
    vertexCount: v0List.length,
    v0: Uint16Array.from(v0List),
    v1: Uint16Array.from(v1List),
    v2: Uint16Array.from(v2List),
    w0: Float32Array.from(w0List),
    w1: Float32Array.from(w1List),
    w2: Float32Array.from(w2List),
    dx: Float32Array.from(dxList),
    dy: Float32Array.from(dyList),
    dz: Float32Array.from(dzList),
    deleteVerts: Uint16Array.from(deleteVerts),
  };
}

/**
 * Parse a MakeHuman .mhmat PBR/Phong material descriptor.
 */
export function parseMHMAT(text) {
  const mat = {
    diffuseColor: [1, 1, 1],
    roughness: 0.78,
    metalness: 0.0,
    opacity: 1.0,
    transparent: false,
    alphaToCoverage: false,
    backfaceCull: false,
    diffuseTexture: null,
    normalmapTexture: null,
    aomapTexture: null,
  };

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const p = line.split(/\s+/);
    const k = p[0];
    if (k === "diffuseColor" && p.length >= 4) {
      mat.diffuseColor = [parseFloat(p[1]), parseFloat(p[2]), parseFloat(p[3])];
    } else if (k === "roughnessFactor") {
      mat.roughness = parseFloat(p[1]);
    } else if (k === "metallicFactor") {
      mat.metalness = parseFloat(p[1]);
    } else if (k === "opacity") {
      mat.opacity = parseFloat(p[1]);
    } else if (k === "transparent") {
      mat.transparent = p[1].toLowerCase() === "true";
    } else if (k === "alphaToCoverage") {
      mat.alphaToCoverage = p[1].toLowerCase() === "true";
    } else if (k === "backfaceCull") {
      mat.backfaceCull = p[1].toLowerCase() === "true";
    } else if (k === "diffuseTexture") {
      mat.diffuseTexture = p.slice(1).join(" ");
    } else if (k === "normalmapTexture") {
      mat.normalmapTexture = p.slice(1).join(" ");
    } else if (k === "aomapTexture") {
      mat.aomapTexture = p.slice(1).join(" ");
    }
  }
  return mat;
}

/**
 * Parse a MakeHuman garment/hair Wavefront .obj preserving original vertex indices for .mhclo binding
 * while splitting UV seams cleanly for Three.js rendering.
 */
export function parseGarmentOBJ(text) {
  const origVerts = [];
  const origUvs = [];
  const triOrigIdx = []; // original vertex index per triangle corner (for welded smooth normals)
  const renderToOrig = [];
  const renderToVt = [];
  const pairMap = new Map();
  const renderIndices = [];

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const p = line.split(/\s+/);
    const tag = p[0];
    if (tag === "v") {
      origVerts.push(parseFloat(p[1]), parseFloat(p[2]), parseFloat(p[3]));
    } else if (tag === "vt") {
      origUvs.push(parseFloat(p[1]), parseFloat(p[2]));
    } else if (tag === "f" && p.length >= 4) {
      const n = p.length - 1;
      const polyOrig = new Int32Array(n);
      const polyRender = new Int32Array(n);
      const vCount = origVerts.length / 3;
      const vtCount = origUvs.length / 2;

      for (let k = 0; k < n; k++) {
        const sub = p[k + 1].split("/");
        let vi = parseInt(sub[0], 10);
        vi = vi < 0 ? vCount + vi : vi - 1;
        let vti = sub.length > 1 && sub[1] ? parseInt(sub[1], 10) : 0;
        vti = vti < 0 ? vtCount + vti : vti - 1;
        if (vti < 0) vti = 0;

        polyOrig[k] = vi;
        const key = vi * 131072 + vti;
        let rIdx = pairMap.get(key);
        if (rIdx === undefined) {
          rIdx = renderToOrig.length;
          pairMap.set(key, rIdx);
          renderToOrig.push(vi);
          renderToVt.push(vti);
        }
        polyRender[k] = rIdx;
      }

      // Fan-triangulate polygon (handles triangles, quads, and n-gons)
      for (let k = 1; k < n - 1; k++) {
        triOrigIdx.push(polyOrig[0], polyOrig[k], polyOrig[k + 1]);
        renderIndices.push(polyRender[0], polyRender[k], polyRender[k + 1]);
      }
    }
  }

  const renderCount = renderToOrig.length;
  const uvs = new Float32Array(renderCount * 2);
  if (origUvs.length > 0) {
    for (let ri = 0; ri < renderCount; ri++) {
      const vti = renderToVt[ri];
      uvs[ri * 2] = origUvs[vti * 2] ?? 0;
      uvs[ri * 2 + 1] = origUvs[vti * 2 + 1] ?? 0;
    }
  }

  return {
    origVertexCount: origVerts.length / 3,
    origPositions: Float32Array.from(origVerts),
    triOrigIndices: Uint32Array.from(triOrigIdx),
    renderToOrigVertex: Uint32Array.from(renderToOrig),
    renderUvs: uvs,
    renderIndices:
      renderCount > 65535 ? Uint32Array.from(renderIndices) : Uint16Array.from(renderIndices),
  };
}

/**
 * Compute smooth area-weighted vertex normals on the unsplit garment topology (avoids UV-seam creases).
 */
function computeWeldedTriangleNormals(origPos, triOrigIndices, origVertexCount, outNormals) {
  outNormals.fill(0);
  for (let i = 0; i < triOrigIndices.length; i += 3) {
    const a = triOrigIndices[i];
    const b = triOrigIndices[i + 1];
    const c = triOrigIndices[i + 2];
    const ax = origPos[a * 3], ay = origPos[a * 3 + 1], az = origPos[a * 3 + 2];
    const ux = origPos[b * 3] - ax, uy = origPos[b * 3 + 1] - ay, uz = origPos[b * 3 + 2] - az;
    const vx = origPos[c * 3] - ax, vy = origPos[c * 3 + 1] - ay, vz = origPos[c * 3 + 2] - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;

    outNormals[a * 3] += nx; outNormals[a * 3 + 1] += ny; outNormals[a * 3 + 2] += nz;
    outNormals[b * 3] += nx; outNormals[b * 3 + 1] += ny; outNormals[b * 3 + 2] += nz;
    outNormals[c * 3] += nx; outNormals[c * 3 + 1] += ny; outNormals[c * 3 + 2] += nz;
  }

  for (let i = 0; i < origVertexCount; i++) {
    const i3 = i * 3;
    const l = Math.hypot(outNormals[i3], outNormals[i3 + 1], outNormals[i3 + 2]);
    if (l > 1e-12) {
      const inv = 1 / l;
      outNormals[i3] *= inv;
      outNormals[i3 + 1] *= inv;
      outNormals[i3 + 2] *= inv;
    } else {
      outNormals[i3 + 1] = 1;
    }
  }
}

/**
 * Detect disconnected sock-cuff shells inside MakeHuman footwear meshes (shoes02/03/05).
 * In MakeHuman system footwear, the shoes sit below y ~ -7.2 dm while the built-in crew socks
 * are separate 144-vertex components extending up the shin (maxY > -7.0 && minY > -8.0).
 */
function detectFootwearSockMask(objData) {
  const n = objData.origVertexCount;
  const mask = new Uint8Array(n);
  const adj = Array.from({ length: n }, () => []);
  const tris = objData.triOrigIndices;
  for (let i = 0; i < tris.length; i += 3) {
    const a = tris[i], b = tris[i + 1], c = tris[i + 2];
    adj[a].push(b, c);
    adj[b].push(a, c);
    adj[c].push(a, b);
  }

  const visited = new Uint8Array(n);
  const queue = new Int32Array(n);
  const pos = objData.origPositions;
  let sockVertCount = 0;

  for (let start = 0; start < n; start++) {
    if (visited[start]) continue;
    let head = 0, tail = 0;
    queue[tail++] = start;
    visited[start] = 1;
    let minY = Infinity, maxY = -Infinity;

    while (head < tail) {
      const u = queue[head++];
      const y = pos[u * 3 + 1];
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      const nbrs = adj[u];
      for (let k = 0; k < nbrs.length; k++) {
        const w = nbrs[k];
        if (!visited[w]) {
          visited[w] = 1;
          queue[tail++] = w;
        }
      }
    }

    // Separate sock tube shell sits above the sole (minY > -8.0) and extends up the shin (maxY > -7.0)
    if (maxY > -7.0 && minY > -8.0 && tail >= 40) {
      for (let k = 0; k < tail; k++) {
        mask[queue[k]] = 1;
      }
      sockVertCount += tail;
    }
  }

  return { mask, hasSockShell: sockVertCount > 0, sockVertCount };
}

/**
 * A single loaded & fitted MakeHuman .mhclo garment or hairstyle bound to the HM08 base & rig.
 */
export class MakeHumanWardrobeItem {
  constructor(meta, mhclo, objData, material) {
    this.meta = meta;
    this.mhclo = mhclo;
    this.obj = objData;
    this.material = material;

    // Reusable working buffers for instant real-time refitting
    this.fittedOrigPos = new Float32Array(objData.origVertexCount * 3);
    this.fittedOrigNorm = new Float32Array(objData.origVertexCount * 3);

    // Preserve original unfiltered triangle indices so inter-garment occlusion can be toggled cleanly
    this._originalRenderIndices = objData.renderIndices.slice();
    this.sockShell =
      meta.slot === "shoes"
        ? detectFootwearSockMask(objData)
        : { mask: null, hasSockShell: false, sockVertCount: 0 };
    // Dynamic normal expansion (in HM08 decimeters) applied to sock cuff when worn OVER leggings
    this.sockNormalOffsetDm = 0;
    // Dynamic waist tuck/flare config: { waistY, fadeTopY, offsetDm } in neutral HM08 decimeters
    this.waistOffsetConfig = null;
    this._autoDeleteVerts = null;
    this._neutralFittedPos = null;

    const renderCount = objData.renderToOrigVertex.length;
    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.BufferAttribute(new Float32Array(renderCount * 3), 3));
    geom.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(renderCount * 3), 3));
    geom.setAttribute("uv", new THREE.BufferAttribute(objData.renderUvs, 2));
    // Provide uv1 alias for aoMap compatibility in Three.js
    geom.setAttribute("uv1", new THREE.BufferAttribute(objData.renderUvs, 2));
    geom.setIndex(new THREE.BufferAttribute(objData.renderIndices, 1));
    this.geometry = geom;
    this.mesh = null;
  }

  /**
   * Build either a THREE.SkinnedMesh (bound to rig.default) or static THREE.Mesh.
   */
  createMesh(rig = null) {
    if (rig) {
      rig.attachSkinningToGarmentGeometry(this.geometry, this.mhclo, this.obj.renderToOrigVertex);
      this.mesh = new THREE.SkinnedMesh(this.geometry, this.material);
      rig.bindSkinnedMesh(this.mesh);
    } else {
      this.mesh = new THREE.Mesh(this.geometry, this.material);
    }
    this.mesh.name = `wardrobe-${this.meta.id}`;
    this.mesh.castShadow = this.meta.slot !== "eyebrows";
    this.mesh.receiveShadow = true;
    return this.mesh;
  }

  /**
   * Refit every garment/hair vertex onto the current morphed HM08 base positions (in decimeters).
   */
  refit(basePosDm, scale = 0.1, yOffset = 0) {
    const c = this.mhclo;
    const orig = this.fittedOrigPos;

    // Compute exact dynamic MakeHuman x/y/z offset scale factors
    const sx =
      Math.abs(basePosDm[c.xScale.v1 * 3] - basePosDm[c.xScale.v0 * 3]) /
      Math.max(1e-4, Math.abs(c.xScale.ref));
    const sy =
      Math.abs(basePosDm[c.yScale.v1 * 3 + 1] - basePosDm[c.yScale.v0 * 3 + 1]) /
      Math.max(1e-4, Math.abs(c.yScale.ref));
    const sz =
      Math.abs(basePosDm[c.zScale.v1 * 3 + 2] - basePosDm[c.zScale.v0 * 3 + 2]) /
      Math.max(1e-4, Math.abs(c.zScale.ref));

    const count = Math.min(c.vertexCount, this.obj.origVertexCount);
    // Tiny outward push for eyebrows/glasses so they never z-fight the face
    const extraZ = this.meta.slot === "eyebrows" ? 0.004 : 0;

    for (let i = 0; i < count; i++) {
      const a3 = c.v0[i] * 3;
      const b3 = c.v1[i] * 3;
      const d3 = c.v2[i] * 3;
      const wa = c.w0[i];
      const wb = c.w1[i];
      const wd = c.w2[i];

      orig[i * 3] =
        wa * basePosDm[a3] + wb * basePosDm[b3] + wd * basePosDm[d3] + c.dx[i] * sx;
      orig[i * 3 + 1] =
        wa * basePosDm[a3 + 1] +
        wb * basePosDm[b3 + 1] +
        wd * basePosDm[d3 + 1] +
        c.dy[i] * sy;
      orig[i * 3 + 2] =
        wa * basePosDm[a3 + 2] +
        wb * basePosDm[b3 + 2] +
        wd * basePosDm[d3 + 2] +
        c.dz[i] * sz +
        extraZ;
    }

    computeWeldedTriangleNormals(
      orig,
      this.obj.triOrigIndices,
      this.obj.origVertexCount,
      this.fittedOrigNorm
    );

    // Optional smooth radial expansion on footwear sock cuffs OR standalone socks when worn OVER leggings/pants.
    // Tapers smoothly to 0 below the shoe collar so the sock tucks cleanly inside the sneaker opening!
    const isStandaloneSock = this.meta.slot === "socks";
    if (this.sockNormalOffsetDm > 0 && (this.sockShell.hasSockShell || isStandaloneSock)) {
      const sMask = isStandaloneSock ? null : this.sockShell.mask;
      const origRest = this.obj.origPositions;
      const maxPush = this.sockNormalOffsetDm * ((sx + sz) * 0.5);
      for (let i = 0; i < count; i++) {
        if (sMask && !sMask[i]) continue;
        // Neutral rest Y of sock runs from -7.80 (inside shoe) to -5.5+ (top cuff)
        const restY = origRest[i * 3 + 1];
        const t = Math.max(0, Math.min(1, (restY - -7.42) / (-7.02 - -7.42)));
        const push = maxPush * (t * t * (3 - 2 * t)); // smoothstep
        if (push > 0) {
          orig[i * 3] += this.fittedOrigNorm[i * 3] * push;
          orig[i * 3 + 1] += this.fittedOrigNorm[i * 3 + 1] * push * 0.25;
          orig[i * 3 + 2] += this.fittedOrigNorm[i * 3 + 2] * push;
        }
      }
      computeWeldedTriangleNormals(
        orig,
        this.obj.triOrigIndices,
        this.obj.origVertexCount,
        this.fittedOrigNorm
      );
    }

    // Optional smooth radial tuck/flare around torso waist when layering a Top with a Bottom (skirts/pants).
    // Strictly constrained to torso X-cylinder (|x| < 2.15 dm) so long sleeves/wrists are never touched!
    if (this.waistOffsetConfig && Math.abs(this.waistOffsetConfig.offsetDm) > 1e-5) {
      const { waistY, fadeTopY, offsetDm } = this.waistOffsetConfig;
      const refPos = this._neutralFittedPos || this.obj.origPositions;
      const radialPush = offsetDm * ((sx + sz) * 0.5);
      const span = Math.max(0.05, fadeTopY - waistY);
      for (let i = 0; i < count; i++) {
        const rx = refPos[i * 3];
        const ry = refPos[i * 3 + 1];
        if (Math.abs(rx) > 2.15 || ry >= fadeTopY) continue;
        // t = 1 at/below waistY, smoothly tapering to 0 at fadeTopY
        const u = Math.max(0, Math.min(1, (fadeTopY - ry) / span));
        const t = u * u * (3 - 2 * u);
        // Smooth radial falloff near |x| = 1.85..2.15 so torso/armpit transition stays seamless
        const xFade = Math.abs(rx) <= 1.85 ? 1 : Math.max(0, (2.15 - Math.abs(rx)) / 0.3);
        const push = radialPush * t * xFade;
        if (Math.abs(push) > 1e-5) {
          orig[i * 3] += this.fittedOrigNorm[i * 3] * push;
          orig[i * 3 + 2] += this.fittedOrigNorm[i * 3 + 2] * push;
        }
      }
      computeWeldedTriangleNormals(
        orig,
        this.obj.triOrigIndices,
        this.obj.origVertexCount,
        this.fittedOrigNorm
      );
    }

    const posAttr = this.geometry.getAttribute("position");
    const normAttr = this.geometry.getAttribute("normal");
    const posArr = posAttr.array;
    const normArr = normAttr.array;
    const r2o = this.obj.renderToOrigVertex;

    for (let ri = 0; ri < r2o.length; ri++) {
      const oi = r2o[ri];
      const o3 = oi * 3;
      const r3 = ri * 3;
      posArr[r3] = orig[o3] * scale;
      posArr[r3 + 1] = orig[o3 + 1] * scale + yOffset;
      posArr[r3 + 2] = orig[o3 + 2] * scale;
      normArr[r3] = this.fittedOrigNorm[o3];
      normArr[r3 + 1] = this.fittedOrigNorm[o3 + 1];
      normArr[r3 + 2] = this.fittedOrigNorm[o3 + 2];
    }

    posAttr.needsUpdate = true;
    normAttr.needsUpdate = true;
    this.geometry.computeBoundingBox();
    this.geometry.computeBoundingSphere();
  }

  /**
   * Filter rendered triangles of this garment by hiding any triangle where all 3 original
   * vertices are flagged in hiddenOrigMask (pass null to restore all triangles).
   */
  setHiddenOrigVertexMask(hiddenOrigMask) {
    const origIdx = this._originalRenderIndices;
    if (!hiddenOrigMask) {
      this.geometry.setIndex(new THREE.BufferAttribute(origIdx.slice(), 1));
      return 0;
    }

    const r2o = this.obj.renderToOrigVertex;
    const kept = [];
    let hiddenTris = 0;

    for (let i = 0; i < origIdx.length; i += 3) {
      const a = origIdx[i];
      const b = origIdx[i + 1];
      const c = origIdx[i + 2];
      if (hiddenOrigMask[r2o[a]] && hiddenOrigMask[r2o[b]] && hiddenOrigMask[r2o[c]]) {
        hiddenTris++;
        continue;
      }
      kept.push(a, b, c);
    }

    const nextArr =
      origIdx instanceof Uint32Array ? Uint32Array.from(kept) : Uint16Array.from(kept);
    this.geometry.setIndex(new THREE.BufferAttribute(nextArr, 1));
    return hiddenTris;
  }

  dispose() {
    this.geometry.dispose();
    if (this.material) {
      if (this.material.map) this.material.map.dispose();
      if (this.material.normalMap) this.material.normalMap.dispose();
      if (this.material.aoMap) this.material.aoMap.dispose();
      this.material.dispose();
    }
  }
}

/**
 * Load a wardrobe item from a base URL (browser) into a ready-to-fit MakeHumanWardrobeItem.
 */
export async function loadWardrobeItemFromURL(baseUrl, itemMeta, textureLoader) {
  const base = baseUrl.endsWith("/") ? baseUrl : baseUrl + "/";
  const [mhcloResp, objResp, mhmatResp] = await Promise.all([
    fetch(base + itemMeta.mhclo),
    fetch(base + itemMeta.obj),
    itemMeta.mhmat ? fetch(base + itemMeta.mhmat) : Promise.resolve(null),
  ]);
  if (!mhcloResp.ok) throw new Error(`Failed loading ${itemMeta.mhclo}`);
  if (!objResp.ok) throw new Error(`Failed loading ${itemMeta.obj}`);

  const mhclo = parseMHCLO(await mhcloResp.text());
  const objData = parseGarmentOBJ(await objResp.text());
  const mhmat = mhmatResp && mhmatResp.ok ? parseMHMAT(await mhmatResp.text()) : null;

  const assetDir = base + itemMeta.mhclo.slice(0, itemMeta.mhclo.lastIndexOf("/") + 1);
  const loader = textureLoader || new THREE.TextureLoader();

  const loadTex = (relPath, isFullWardrobeRel, isSRGB) => {
    if (!relPath) return null;
    const clean = relPath.replace(/\\/g, "/");
    const url = isFullWardrobeRel ? base + clean : assetDir + clean;
    const t = loader.load(url);
    t.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 4;
    return t;
  };

  const isHair = itemMeta.slot === "hair" || itemMeta.slot === "facial_hair";
  const isBrows = itemMeta.slot === "eyebrows";
  const isGlasses = itemMeta.slot === "glasses";
  const isJewelry = itemMeta.slot === "jewelry";

  const map =
    itemMeta.resolvedDiffuse !== undefined
      ? loadTex(itemMeta.resolvedDiffuse, true, true)
      : loadTex(mhmat?.diffuseTexture, false, true);
  const normalMap =
    itemMeta.resolvedNormal !== undefined
      ? loadTex(itemMeta.resolvedNormal, true, false)
      : loadTex(mhmat?.normalmapTexture, false, false);
  const aoMap =
    itemMeta.resolvedAo !== undefined
      ? loadTex(itemMeta.resolvedAo, true, false)
      : loadTex(mhmat?.aomapTexture, false, false);

  let baseColor = new THREE.Color(itemMeta.defaultColor || "#ffffff");
  if (!map && (!itemMeta.defaultColor || itemMeta.defaultColor.toLowerCase() === "#ffffff") && mhmat?.diffuseColor) {
    baseColor.setRGB(
      Math.max(0, Math.min(1, mhmat.diffuseColor[0])),
      Math.max(0, Math.min(1, mhmat.diffuseColor[1])),
      Math.max(0, Math.min(1, mhmat.diffuseColor[2]))
    );
  }

  const matOpts = {
    color: baseColor,
    roughness: isHair ? 0.72 : isGlasses ? 0.12 : isJewelry ? 0.22 : mhmat?.roughness ?? 0.78,
    metalness: isGlasses ? 0.35 : isJewelry ? Math.max(0.55, mhmat?.metalness ?? 0) : mhmat?.metalness ?? 0.02,
    side: mhmat?.backfaceCull ? THREE.FrontSide : THREE.DoubleSide,
  };
  if (map) matOpts.map = map;
  if (normalMap) matOpts.normalMap = normalMap;
  if (aoMap) {
    matOpts.aoMap = aoMap;
    matOpts.aoMapIntensity = 0.7;
  }

  if (isHair) {
    // Alpha-cutout hair cards: clean depth sorting + real cast shadows + crisp hair strands
    matOpts.alphaTest = 0.28;
    matOpts.transparent = false;
    matOpts.side = THREE.DoubleSide;
  } else if (isBrows) {
    matOpts.transparent = true;
    matOpts.depthWrite = false;
    matOpts.polygonOffset = true;
    matOpts.polygonOffsetFactor = -2;
  } else if (isGlasses) {
    matOpts.transparent = true;
    matOpts.opacity = 0.72;
  } else if (mhmat?.transparent && !mhmat?.alphaToCoverage) {
    matOpts.transparent = true;
    matOpts.opacity = mhmat.opacity;
  }

  const material = new THREE.MeshStandardMaterial(matOpts);
  return new MakeHumanWardrobeItem(itemMeta, mhclo, objData, material);
}

const AUTO_DELETE_SLOTS = new Set(["top", "bottom", "dress", "outfit", "shoes", "socks", "gloves"]);
let _cachedBodySurfaceIndex = null;

function getBodySurfaceIndex(hm08Topo, neutralBasePositions) {
  if (_cachedBodySurfaceIndex) return _cachedBodySurfaceIndex;
  const pos = neutralBasePositions || hm08Topo?.positions;
  const quads = hm08Topo?.quads;
  const quadCount = hm08Topo?.quadCount || 0;
  if (!pos || !quads || quadCount === 0) return null;

  const adjSets = Array.from({ length: 13380 }, () => new Set());
  for (let f = 0; f < quadCount; f++) {
    const a = quads[f * 4];
    const b = quads[f * 4 + 1];
    const c = quads[f * 4 + 2];
    const d = quads[f * 4 + 3];
    if (a >= 13380 || b >= 13380 || c >= 13380 || d >= 13380) continue;
    adjSets[a].add(b); adjSets[a].add(d);
    adjSets[b].add(a); adjSets[b].add(c);
    adjSets[c].add(b); adjSets[c].add(d);
    adjSets[d].add(c); adjSets[d].add(a);
  }
  const adj = adjSets.map((s) => Array.from(s));

  const cell = 0.5;
  const grid = new Map();
  for (let vi = 0; vi < 13380; vi++) {
    const ix = Math.floor(pos[vi * 3] / cell);
    const iy = Math.floor(pos[vi * 3 + 1] / cell);
    const iz = Math.floor(pos[vi * 3 + 2] / cell);
    const k = `${ix},${iy},${iz}`;
    let arr = grid.get(k);
    if (!arr) {
      arr = [];
      grid.set(k, arr);
    }
    arr.push(vi);
  }

  _cachedBodySurfaceIndex = { pos, adj, grid, cell };
  return _cachedBodySurfaceIndex;
}

function getNeutralFittedGarmentPositions(item, neutralBasePositions) {
  if (item._neutralFittedPos) return item._neutralFittedPos;
  if (!neutralBasePositions) return item.obj.origPositions;
  const c = item.mhclo;
  const count = Math.min(c.vertexCount, item.obj.origVertexCount);
  const out = new Float32Array(item.obj.origVertexCount * 3);
  const sx =
    Math.abs(neutralBasePositions[c.xScale.v1 * 3] - neutralBasePositions[c.xScale.v0 * 3]) /
    Math.max(1e-4, Math.abs(c.xScale.ref));
  const sy =
    Math.abs(
      neutralBasePositions[c.yScale.v1 * 3 + 1] - neutralBasePositions[c.yScale.v0 * 3 + 1]
    ) / Math.max(1e-4, Math.abs(c.yScale.ref));
  const sz =
    Math.abs(
      neutralBasePositions[c.zScale.v1 * 3 + 2] - neutralBasePositions[c.zScale.v0 * 3 + 2]
    ) / Math.max(1e-4, Math.abs(c.zScale.ref));

  for (let i = 0; i < count; i++) {
    const a3 = c.v0[i] * 3;
    const b3 = c.v1[i] * 3;
    const d3 = c.v2[i] * 3;
    out[i * 3] =
      c.w0[i] * neutralBasePositions[a3] +
      c.w1[i] * neutralBasePositions[b3] +
      c.w2[i] * neutralBasePositions[d3] +
      c.dx[i] * sx;
    out[i * 3 + 1] =
      c.w0[i] * neutralBasePositions[a3 + 1] +
      c.w1[i] * neutralBasePositions[b3 + 1] +
      c.w2[i] * neutralBasePositions[d3 + 1] +
      c.dy[i] * sy;
    out[i * 3 + 2] =
      c.w0[i] * neutralBasePositions[a3 + 2] +
      c.w1[i] * neutralBasePositions[b3 + 2] +
      c.w2[i] * neutralBasePositions[d3 + 2] +
      c.dz[i] * sz;
  }
  item._neutralFittedPos = out;
  return out;
}

/**
 * Return authored delete_verts from .mhclo, or automatically synthesize a safe 2-ring-eroded
 * interior body mask for opaque community garments whose upstream .mhclo shipped with 0 delete_verts
 * (e.g. Fisherman Sweater, Black Dress, Evening Gown, Cargo Pants, Mini Skirts).
 */
export function getEffectiveDeleteVerts(item, bodyGeometry, neutralBasePositions = null) {
  if (item.mhclo.deleteVerts && item.mhclo.deleteVerts.length > 0) {
    return item.mhclo.deleteVerts;
  }
  if (!AUTO_DELETE_SLOTS.has(item.meta?.slot) || item.material?.transparent) {
    return item.mhclo.deleteVerts;
  }
  if (item._autoDeleteVerts) return item._autoDeleteVerts;

  const hm08Topo = bodyGeometry?.userData?.hm08?.fullTopology;
  const surf = getBodySurfaceIndex(hm08Topo, neutralBasePositions);
  if (!surf) return item.mhclo.deleteVerts;

  const { pos, adj, grid, cell } = surf;
  const gPos = getNeutralFittedGarmentPositions(item, pos);
  const c = item.mhclo;
  const mask = new Uint8Array(13380);
  const radius = 0.28;
  const r2 = radius * radius;

  for (let i = 0; i < c.vertexCount; i++) {
    const v0 = c.v0[i];
    const v1 = c.v1[i];
    const v2 = c.v2[i];
    if (v0 < 13380 && v1 < 13380 && v2 < 13380) {
      // Directly body-bound garment: mark ONLY the exact bound body triangle (never spills past cuffs/collar!)
      mask[v0] = 1;
      mask[v1] = 1;
      mask[v2] = 1;
      continue;
    }

    // Helper-bound garment (helper-tights / helper-skirt): map to ONLY the single nearest body vertex
    const gx = gPos[i * 3];
    const gy = gPos[i * 3 + 1];
    const gz = gPos[i * 3 + 2];
    const ix0 = Math.floor((gx - radius) / cell);
    const ix1 = Math.floor((gx + radius) / cell);
    const iy0 = Math.floor((gy - radius) / cell);
    const iy1 = Math.floor((gy + radius) / cell);
    const iz0 = Math.floor((gz - radius) / cell);
    const iz1 = Math.floor((gz + radius) / cell);
    let bestVi = -1;
    let bestD2 = r2;
    for (let ix = ix0; ix <= ix1; ix++) {
      for (let iy = iy0; iy <= iy1; iy++) {
        for (let iz = iz0; iz <= iz1; iz++) {
          const list = grid.get(`${ix},${iy},${iz}`);
          if (!list) continue;
          for (let k = 0; k < list.length; k++) {
            const vi = list[k];
            const dx = pos[vi * 3] - gx;
            const dy = pos[vi * 3 + 1] - gy;
            const dz = pos[vi * 3 + 2] - gz;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 < bestD2) {
              bestD2 = d2;
              bestVi = vi;
            }
          }
        }
      }
    }
    if (bestVi >= 0) mask[bestVi] = 1;
  }

  // 1. Light interior closing (fill 1-vertex sparse gaps where >=3 neighbors are covered)
  for (let pass = 0; pass < 2; pass++) {
    const next = mask.slice();
    for (let vi = 0; vi < 13380; vi++) {
      if (mask[vi]) continue;
      const nb = adj[vi];
      let cnt = 0;
      for (let k = 0; k < nb.length; k++) if (mask[nb[k]]) cnt++;
      if (nb.length >= 3 && cnt >= Math.max(3, nb.length - 1)) next[vi] = 1;
    }
    mask.set(next);
  }

  // 2. Flood-fill enclosed interior uncovered islands (< 120 verts, e.g. sparse sweater mesh over bust/back).
  // True exterior openings (head/neck, hands, legs) are large components (> 200 verts) and stay 100% untouched!
  const visited = new Uint8Array(13380);
  const queue = new Int32Array(13380);
  for (let start = 0; start < 13380; start++) {
    if (mask[start] || visited[start]) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    visited[start] = 1;
    while (head < tail) {
      const u = queue[head++];
      const nb = adj[u];
      for (let k = 0; k < nb.length; k++) {
        const w = nb[k];
        if (!mask[w] && !visited[w]) {
          visited[w] = 1;
          queue[tail++] = w;
        }
      }
    }
    if (tail < 120) {
      for (let k = 0; k < tail; k++) mask[queue[k]] = 1;
    }
  }

  // 3. Erode 2 rings strictly inward from ONLY the true exterior openings (collar, cuffs, neckline, hem!)
  for (let pass = 0; pass < 2; pass++) {
    const next = mask.slice();
    for (let vi = 0; vi < 13380; vi++) {
      if (!mask[vi]) continue;
      const nb = adj[vi];
      for (let k = 0; k < nb.length; k++) {
        if (!mask[nb[k]]) {
          next[vi] = 0;
          break;
        }
      }
    }
    mask.set(next);
  }

  const out = [];
  for (let vi = 0; vi < 13380; vi++) if (mask[vi]) out.push(vi);
  item._autoDeleteVerts = Uint16Array.from(out);
  return item._autoDeleteVerts;
}

/**
 * Apply MakeHuman's delete_verts occlusion mask to the body mesh geometry's triangle index buffer
 * so covered body polygons never clip through equipped shirts, pants, dresses, or shoes.
 */
export function applyBodyDeleteVertsMask(bodyGeometry, activeWardrobeItems, options = {}) {
  const { clipShoesDeleteVertsToFoot = false, neutralBasePositions = null } = options;
  const info = bodyGeometry.userData?.hm08;
  if (!info) return;

  // Preserve original unfiltered index buffer once
  if (!info._originalTriIndex) {
    info._originalTriIndex = bodyGeometry.getIndex().array.slice();
    info._originalGroups = bodyGeometry.groups.map((g) => ({ ...g }));
  }

  const basePos = neutralBasePositions || info.fullTopology?.positions || null;
  const hiddenMask = new Uint8Array(19158);
  let hasAnyHidden = false;
  for (const item of activeWardrobeItems) {
    const dv = getEffectiveDeleteVerts(item, bodyGeometry, basePos);
    const clipFootOnly = clipShoesDeleteVertsToFoot && item.meta.slot === "shoes" && basePos;
    for (let i = 0; i < dv.length; i++) {
      const vi = dv[i];
      if (clipFootOnly && basePos[vi * 3 + 1] >= -7.22) continue;
      hiddenMask[vi] = 1;
      hasAnyHidden = true;
    }
  }

  const origIdx = info._originalTriIndex;
  const origGroups = info._originalGroups;
  const r2b = info.renderToBaseVertex;

  if (!hasAnyHidden) {
    bodyGeometry.setIndex(new THREE.BufferAttribute(origIdx.slice(), 1));
    bodyGeometry.clearGroups();
    for (const g of origGroups) bodyGeometry.addGroup(g.start, g.count, g.materialIndex);
    return;
  }

  // Rebuild index buffer group-by-group skipping triangles where all 3 vertices are hidden
  const kept = [];
  const newGroups = [];
  for (const g of origGroups) {
    const newStart = kept.length;
    const end = g.start + g.count;
    // Only apply delete_verts to 'body' faces (keep eyes, teeth, tongue, eyelashes visible)
    const isBodyGroup = info.groupMaterialOrder[g.materialIndex] === "body";
    if (!isBodyGroup) {
      for (let i = g.start; i < end; i++) kept.push(origIdx[i]);
    } else {
      for (let i = g.start; i < end; i += 3) {
        const a = origIdx[i];
        const b = origIdx[i + 1];
        const c = origIdx[i + 2];
        if (hiddenMask[r2b[a]] && hiddenMask[r2b[b]] && hiddenMask[r2b[c]]) {
          continue;
        }
        kept.push(a, b, c);
      }
    }
    const newCount = kept.length - newStart;
    if (newCount > 0) {
      newGroups.push({ start: newStart, count: newCount, materialIndex: g.materialIndex });
    }
  }

  const nextArr =
    origIdx instanceof Uint32Array ? Uint32Array.from(kept) : Uint16Array.from(kept);
  bodyGeometry.setIndex(new THREE.BufferAttribute(nextArr, 1));
  bodyGeometry.clearGroups();
  for (const g of newGroups) bodyGeometry.addGroup(g.start, g.count, g.materialIndex);
}

/**
 * Resolve clean inter-garment layering & occlusion across body + all equipped clothes/shoes:
 *  1. Applies MakeHuman's delete_verts body occlusion mask (when enableBodyMask is true).
 *  2. Prevents footed tights/leggings or pant cuffs from poking through shoes/boots.
 *  3. Resolves footwear built-in crew socks cleanly against leggings and pants:
 *     - 'auto': Socks cleanly OVER skin-tight leggings (with smooth cuff expansion + inner foot/shin
 *       occlusion); socks hidden under loose pants/jeans/casual suits; native socks on bare legs/dress.
 *     - 'over': Force socks cleanly OVER leggings & pants.
 *     - 'hidden': Hide built-in footwear socks completely (no-show look; hides leggings foot inside shoe).
 *     - 'native': Leave all garment meshes unfiltered/unexpanded.
 *
 * Returns true if any item's sockNormalOffsetDm changed and needs refit().
 */
export function resolveWardrobeLayering(bodyGeometry, activeWardrobeItems, options = {}) {
  const {
    enableBodyMask = true,
    sockMode = "auto", // 'auto' | 'over' | 'hidden' | 'native'
    topBottomMode = "auto", // 'auto' | 'tuck' | 'over' | 'native'
    neutralBasePositions = null, // hm08.positions (neutral decimeters for Y-zone tests)
  } = options;

  const basePos =
    neutralBasePositions || bodyGeometry.userData?.hm08?.fullTopology?.positions || null;

  let needsRefit = false;

  const setWaistConfig = (item, cfg) => {
    const prev = item.waistOffsetConfig;
    const same =
      (!prev && !cfg) ||
      (prev &&
        cfg &&
        Math.abs(prev.waistY - cfg.waistY) < 1e-4 &&
        Math.abs(prev.fadeTopY - cfg.fadeTopY) < 1e-4 &&
        Math.abs(prev.offsetDm - cfg.offsetDm) < 1e-5);
    if (!same) {
      item.waistOffsetConfig = cfg;
      needsRefit = true;
    }
  };

  // Partition active garments by slot and clear stale waist/sock offsets
  const shoesItems = [];
  const standaloneSocks = [];
  const topItems = [];
  const bottomItems = [];
  const legGarments = [];
  for (const item of activeWardrobeItems) {
    setWaistConfig(item, null);
    if (item.meta.slot === "shoes") shoesItems.push(item);
    else if (item.meta.slot === "socks") standaloneSocks.push(item);
    else if (item.meta.slot === "top") topItems.push(item);
    else if (item.meta.slot === "bottom") {
      bottomItems.push(item);
      legGarments.push(item);
    } else if (item.meta.slot === "outfit") {
      legGarments.push(item);
    } else {
      item.setHiddenOrigVertexMask(null);
      if (item.sockNormalOffsetDm !== 0) {
        item.sockNormalOffsetDm = 0;
        needsRefit = true;
      }
    }
  }

  // Classify equipped lower-body garments for sock/shoe resolution
  const hasLeggings = legGarments.some((it) => it.meta.id.includes("leggings"));
  const hasShinCoveringPants = legGarments.some((it) => {
    const pos = getNeutralFittedGarmentPositions(it, basePos);
    for (let i = 0; i < it.obj.origVertexCount; i++) {
      if (pos[i * 3 + 1] < -6.5) return true;
    }
    return false;
  });

  // Resolve effective sock strategy
  let effectiveSockMode = sockMode;
  if (sockMode === "auto") {
    if (hasLeggings) effectiveSockMode = "over";
    else if (hasShinCoveringPants) effectiveSockMode = "hidden";
    else effectiveSockMode = "native";
  }

  // 1. Body skin occlusion (uses authored delete_verts OR auto-synthesized mask for 0-delete_verts opaque clothes!)
  applyBodyDeleteVertsMask(bodyGeometry, enableBodyMask ? activeWardrobeItems : [], {
    clipShoesDeleteVertsToFoot:
      effectiveSockMode === "hidden" && shoesItems.length > 0 && standaloneSocks.length === 0,
    neutralBasePositions: basePos,
  });

  // Per-garment accumulative hidden-vertex masks (combined cleanly across shoes + top/bottom layering)
  const hiddenMasks = new Map(); // item -> Uint8Array
  const markHidden = (item, oi) => {
    let m = hiddenMasks.get(item);
    if (!m) {
      m = new Uint8Array(item.obj.origVertexCount);
      hiddenMasks.set(item, m);
    }
    m[oi] = 1;
  };

  // 2. Shoes & Socks inter-garment layering
  if (sockMode === "native" || (shoesItems.length === 0 && standaloneSocks.length === 0)) {
    for (const item of [...shoesItems, ...standaloneSocks]) {
      if (item.sockNormalOffsetDm !== 0) {
        item.sockNormalOffsetDm = 0;
        needsRefit = true;
      }
    }
  } else {
    const shoeDelFull = new Uint8Array(19158);
    const shoeDelFoot = new Uint8Array(19158);
    for (const sh of shoesItems) {
      const dv = getEffectiveDeleteVerts(sh, bodyGeometry, basePos);
      for (let i = 0; i < dv.length; i++) {
        const vi = dv[i];
        shoeDelFull[vi] = 1;
        if (!basePos || basePos[vi * 3 + 1] < -7.22) {
          shoeDelFoot[vi] = 1;
        }
      }
    }
    for (const sk of standaloneSocks) {
      const dv = getEffectiveDeleteVerts(sk, bodyGeometry, basePos);
      for (let i = 0; i < dv.length; i++) {
        shoeDelFull[dv[i]] = 1;
      }
    }

    for (const sh of shoesItems) {
      if ((effectiveSockMode === "hidden" || standaloneSocks.length > 0) && sh.sockShell.hasSockShell) {
        for (let oi = 0; oi < sh.obj.origVertexCount; oi++) {
          if (sh.sockShell.mask[oi]) markHidden(sh, oi);
        }
        if (sh.sockNormalOffsetDm !== 0) {
          sh.sockNormalOffsetDm = 0;
          needsRefit = true;
        }
      } else if (effectiveSockMode === "over" && sh.sockShell.hasSockShell && hasShinCoveringPants) {
        const targetOffset = 0.068;
        if (Math.abs(sh.sockNormalOffsetDm - targetOffset) > 1e-5) {
          sh.sockNormalOffsetDm = targetOffset;
          needsRefit = true;
        }
      } else if (sh.sockNormalOffsetDm !== 0) {
        sh.sockNormalOffsetDm = 0;
        needsRefit = true;
      }
    }

    for (const sk of standaloneSocks) {
      if (shoesItems.length > 0) {
        const c = sk.mhclo;
        const pos = getNeutralFittedGarmentPositions(sk, basePos);
        for (let oi = 0; oi < c.vertexCount; oi++) {
          const restY = pos[oi * 3 + 1];
          if ((shoeDelFoot[c.v0[oi]] && shoeDelFoot[c.v1[oi]] && shoeDelFoot[c.v2[oi]]) || restY < -7.32) {
            markHidden(sk, oi);
          }
        }
      }
      const wantOver = (effectiveSockMode === "over" || hasLeggings) && hasShinCoveringPants;
      const targetOffset = wantOver ? 0.055 : 0;
      if (Math.abs(sk.sockNormalOffsetDm - targetOffset) > 1e-5) {
        sk.sockNormalOffsetDm = targetOffset;
        needsRefit = true;
      }
    }

    for (const leg of legGarments) {
      const c = leg.mhclo;
      const pos = getNeutralFittedGarmentPositions(leg, basePos);
      const activeDel = effectiveSockMode === "over" || standaloneSocks.length > 0 ? shoeDelFull : shoeDelFoot;
      for (let oi = 0; oi < c.vertexCount; oi++) {
        const restY = pos[oi * 3 + 1];
        const inZone =
          (activeDel[c.v0[oi]] && activeDel[c.v1[oi]] && activeDel[c.v2[oi]]) ||
          (shoesItems.length > 0 && restY < -7.32);
        if (inZone) markHidden(leg, oi);
      }
    }
  }

  // 3. Top vs Bottom Waist Layering (MakeHuman z_depth + smart tuck / over-waist drape)
  if (topBottomMode !== "native" && topItems.length > 0 && bottomItems.length > 0) {
    // Compute combined neutral waistband top Y across equipped bottoms
    let bottomTopY = -Infinity;
    const bottomDelMask = new Uint8Array(19158);
    for (const bot of bottomItems) {
      const bPos = getNeutralFittedGarmentPositions(bot, basePos);
      for (let i = 0; i < bot.obj.origVertexCount; i++) {
        const y = bPos[i * 3 + 1];
        if (y > bottomTopY) bottomTopY = y;
      }
      const dv = getEffectiveDeleteVerts(bot, bodyGeometry, basePos);
      for (let i = 0; i < dv.length; i++) bottomDelMask[dv[i]] = 1;
    }

    for (const top of topItems) {
      const tPos = getNeutralFittedGarmentPositions(top, basePos);
      const topId = (top.meta?.id || "").toLowerCase();
      const isOuterCoat =
        topId.includes("labcoat") ||
        topId.includes("lab_coat") ||
        topId.includes("coat") ||
        topId.includes("tunic") ||
        topId.includes("jacket");

      // Check whether this top actually overlaps the bottom vertically inside the torso cylinder
      let topMinTorsoY = Infinity;
      for (let i = 0; i < top.obj.origVertexCount; i++) {
        if (Math.abs(tPos[i * 3]) < 2.15 && tPos[i * 3 + 1] < topMinTorsoY) {
          topMinTorsoY = tPos[i * 3 + 1];
        }
      }
      if (topMinTorsoY >= bottomTopY - 0.02) continue; // no waist overlap (e.g. crop top)

      let mode = topBottomMode;
      if (mode === "auto") {
        // Respect explicit higher z_depth if authored, or wear outer coats/tunics over bottoms & tuck tops/sweaters in
        const maxBotZ = Math.max(...bottomItems.map((b) => b.mhclo.zDepth || 50));
        if (isOuterCoat || (top.mhclo.zDepth || 50) > maxBotZ) mode = "over";
        else mode = "tuck";
      }

      if (mode === "tuck") {
        // Gently tuck top torso vertices inward under the waistband while keeping 3.5 cm of top
        // extending inside the skirt/pants lip so looking down from above never shows a gap!
        setWaistConfig(top, {
          waistY: bottomTopY - 0.12,
          fadeTopY: bottomTopY + 0.24,
          offsetDm: -0.032,
        });
        const c = top.mhclo;
        const cutY = bottomTopY - 0.36;
        for (let oi = 0; oi < c.vertexCount; oi++) {
          const rx = tPos[oi * 3];
          const ry = tPos[oi * 3 + 1];
          if (Math.abs(rx) > 2.15) continue; // never hide arms/sleeves
          const inBotDel =
            bottomDelMask[c.v0[oi]] && bottomDelMask[c.v1[oi]] && bottomDelMask[c.v2[oi]];
          if (ry < cutY || (ry < bottomTopY - 0.22 && inBotDel)) {
            markHidden(top, oi);
          }
        }
      } else if (mode === "over") {
        // Flare overlapping top hem cleanly outside the waistband and hide covered bottom waistband inside!
        setWaistConfig(top, {
          waistY: bottomTopY - 0.18,
          fadeTopY: bottomTopY + 0.3,
          offsetDm: 0.07,
        });
        const topDelMask = new Uint8Array(19158);
        const tdv = getEffectiveDeleteVerts(top, bodyGeometry, basePos);
        for (let i = 0; i < tdv.length; i++) topDelMask[tdv[i]] = 1;
        for (const bot of bottomItems) {
          const bc = bot.mhclo;
          const bPos = getNeutralFittedGarmentPositions(bot, basePos);
          for (let oi = 0; oi < bc.vertexCount; oi++) {
            const by = bPos[oi * 3 + 1];
            if (by > topMinTorsoY + 0.18) {
              const inTopDel =
                topDelMask[bc.v0[oi]] && topDelMask[bc.v1[oi]] && topDelMask[bc.v2[oi]];
              if (inTopDel) markHidden(bot, oi);
            }
          }
        }
      }
    }
  }

  // Apply final combined hidden vertex masks to every active garment
  for (const item of activeWardrobeItems) {
    const m = hiddenMasks.get(item) || null;
    item.setHiddenOrigVertexMask(m);
  }

  return needsRefit;
}
