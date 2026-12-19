/**
 * MakeHuman HM08 Three.js SkinnedMesh Rigging & Pose Engine (rig.default, CC0 1.0).
 *
 * Features:
 *  - Full 163-bone MakeHuman default skeleton (topologically ordered)
 *  - Decodes compact binary skinning weights (rig-default.mhsk, 93 KB, all 19,158 HM08 verts)
 *  - Real-time morph-aware rebinding: bone pivots & bind-inverses update live when you morph
 *    Gender, Age (Baby <-> Adult), Height, Weight, Muscle, or Proportions!
 *  - Exact barycentric skin-weight transfer onto any .mhclo clothing or hair mesh
 *  - Built-in MakeHuman Pose Presets + interactive per-joint pose controls + subtle idle breathing
 */

import * as THREE from "three";
import { inflateRaw } from "./inflate.js";

/**
 * Decode rig-default.mhsk binary skinning weights for all 19,158 HM08 vertices.
 * Returns flat interleaved top-4 bone indices (Uint8Array) and normalized weights (Float32Array).
 */
export function decodeRigWeights(compressedBytes, vertexCount, expectedRawBytes = 0) {
  const raw = inflateRaw(compressedBytes, expectedRawBytes || vertexCount * 12);
  const skinIndices = new Uint8Array(vertexCount * 4);
  const skinWeights = new Float32Array(vertexCount * 4);

  const wBase = vertexCount * 4;
  const inv65535 = 1 / 65535;

  for (let vi = 0; vi < vertexCount; vi++) {
    const o4 = vi * 4;
    for (let slot = 0; slot < 4; slot++) {
      skinIndices[o4 + slot] = raw[slot * vertexCount + vi];
      const wOff = wBase + (slot * vertexCount + vi) * 2;
      const qw = raw[wOff] | (raw[wOff + 1] << 8);
      skinWeights[o4 + slot] = qw * inv65535;
    }
  }

  return { skinIndices, skinWeights };
}

/** Default interactive pose slider offsets (radians) */
export function createDefaultPoseState() {
  return {
    preset: "A-Pose (Rest)",
    breathing: false,
    sliders: {
      headYaw: 0,
      headPitch: 0,
      headTilt: 0,
      jawOpen: 0,
      spineBend: 0,
      spineTwist: 0,
      spineLean: 0,
      armRaiseL: 0,
      armRaiseR: 0,
      armSwingL: 0,
      armSwingR: 0,
      elbowBendL: 0,
      elbowBendR: 0,
      legSwingL: 0,
      legSwingR: 0,
      kneeBendL: 0,
      kneeBendR: 0,
    },
  };
}

/**
 * MakeHuman Pose Presets defined as clean world-aligned Euler [rx, ry, rz] (in radians)
 * on key bones of rig.default. Positive axes: +X = left, +Y = up, +Z = forward.
 *  - Left arm raise (+Z lifts arm up; -Z lowers arm to side)
 *  - Right arm raise (-Z lifts arm up; +Z lowers arm to side)
 *  - Leg forward (-X lifts thigh forward); Knee bend (+X bends shin back)
 */
export const MAKEHUMAN_POSE_PRESETS = Object.freeze({
  "A-Pose (Rest)": {
    rootOffset: [0, 0, 0],
    bones: {},
  },
  "T-Pose": {
    rootOffset: [0, 0, 0],
    bones: {
      "clavicle.L": [0, 0, 0.14],
      "shoulder01.L": [0.02, 0, 0.24],
      "upperarm01.L": [0.04, 0, 0.4],
      "clavicle.R": [0, 0, -0.14],
      "shoulder01.R": [0.02, 0, -0.24],
      "upperarm01.R": [0.04, 0, -0.4],
      "lowerarm01.L": [0, 0.16, 0.04],
      "lowerarm01.R": [0, -0.16, -0.04],
      "wrist.L": [0, 0, -0.05],
      "wrist.R": [0, 0, 0.05],
    },
  },
  "Relaxed Standing": {
    rootOffset: [0, -0.012, 0],
    bones: {
      "root": [0, 0.05, -0.02],
      "spine05": [0.02, -0.03, 0.02],
      "spine03": [-0.02, -0.03, 0.01],
      "spine01": [-0.02, 0, 0],
      "neck01": [0.03, -0.06, 0.02],
      "head": [0.02, -0.08, -0.03],
      "clavicle.L": [0, 0, -0.07],
      "shoulder01.L": [0.02, 0.02, -0.14],
      "upperarm01.L": [0.05, 0.03, -0.36],
      "clavicle.R": [0, 0, 0.07],
      "shoulder01.R": [0.03, -0.02, 0.14],
      "upperarm01.R": [0.06, -0.03, 0.36],
      "lowerarm01.L": [-0.24, 0.1, -0.04],
      "lowerarm01.R": [-0.28, -0.1, 0.04],
      "upperleg01.L": [-0.04, 0.06, 0.04],
      "upperleg01.R": [0.04, -0.08, -0.06],
      "lowerleg01.L": [0.06, 0, 0],
      "lowerleg01.R": [0.04, 0, 0],
      "foot.L": [-0.02, 0, 0],
      "foot.R": [-0.04, 0, 0],
    },
  },
  "Heroic Stance": {
    rootOffset: [0, -0.02, 0],
    bones: {
      "root": [-0.03, 0.08, 0],
      "spine04": [-0.05, -0.04, 0],
      "spine02": [-0.06, -0.04, 0],
      "neck01": [0.05, -0.04, 0],
      "head": [0.04, -0.1, 0.02],
      "clavicle.L": [0, -0.05, 0.02],
      "shoulder01.L": [0.04, -0.06, -0.1],
      "upperarm01.L": [0.08, -0.12, -0.24],
      "clavicle.R": [0, 0.05, -0.02],
      "shoulder01.R": [0.04, 0.06, 0.1],
      "upperarm01.R": [0.08, 0.12, 0.24],
      "lowerarm01.L": [-0.45, -0.25, -0.35],
      "lowerarm01.R": [-0.45, 0.25, 0.35],
      "upperleg01.L": [-0.08, 0.12, 0.14],
      "upperleg01.R": [0.06, -0.12, -0.14],
      "lowerleg01.L": [0.1, 0, -0.08],
      "lowerleg01.R": [0.06, 0, 0.08],
      "foot.L": [-0.02, 0, -0.06],
      "foot.R": [-0.06, 0, 0.06],
    },
  },
  "Walking Mid-Stride": {
    rootOffset: [0, -0.045, 0],
    bones: {
      "root": [0.05, 0.08, -0.03],
      "spine05": [0.03, -0.06, 0.03],
      "spine03": [0.02, -0.08, 0.01],
      "spine01": [0, -0.06, 0],
      "neck01": [-0.04, 0.08, 0],
      "head": [-0.04, 0.06, 0],
      "clavicle.L": [0.06, 0, -0.06],
      "shoulder01.L": [0.12, 0, -0.12],
      "upperarm01.L": [0.24, 0, -0.32],
      "clavicle.R": [-0.06, 0, 0.06],
      "shoulder01.R": [-0.14, 0, 0.12],
      "upperarm01.R": [-0.26, 0, 0.32],
      "lowerarm01.L": [-0.25, 0, 0],
      "lowerarm01.R": [-0.55, 0, 0],
      "upperleg01.L": [-0.5, 0, 0.03],
      "lowerleg01.L": [0.22, 0, 0],
      "foot.L": [0.18, 0, 0],
      "upperleg01.R": [0.36, 0, -0.03],
      "lowerleg01.R": [0.58, 0, 0],
      "foot.R": [0.22, 0, 0],
    },
  },
  "Waving Hello": {
    rootOffset: [0, -0.01, 0],
    bones: {
      "root": [0, -0.06, 0.02],
      "spine04": [-0.02, 0.04, -0.03],
      "spine02": [-0.02, 0.06, -0.03],
      "head": [-0.05, 0.1, -0.09],
      "jaw": [0.06, 0, 0],
      // Anatomical 4-bone scapulohumeral rhythm prevents collarbone pinching!
      "clavicle.R": [-0.05, 0.04, -0.28],
      "shoulder01.R": [-0.08, 0.04, -0.44],
      "upperarm01.R": [-0.1, 0.06, -0.62],
      "upperarm02.R": [-0.04, 0.05, -0.14],
      "lowerarm01.R": [-0.3, 0.14, -1.1],
      "wrist.R": [0, 0.12, 0.1],
      "clavicle.L": [0, 0, -0.06],
      "shoulder01.L": [0.02, 0, -0.14],
      "upperarm01.L": [0.06, 0, -0.38],
      "lowerarm01.L": [-0.26, 0.08, 0],
      "upperleg01.L": [-0.03, 0.08, 0.05],
      "upperleg01.R": [0.02, -0.06, -0.05],
    },
  },
  "Seated": {
    rootOffset: [0, -0.44, 0],
    bones: {
      "root": [-0.04, 0, 0],
      "spine05": [0.05, 0, 0],
      "spine03": [0.04, 0, 0],
      "head": [0.04, 0.08, 0],
      "clavicle.L": [-0.04, 0, -0.08],
      "shoulder01.L": [-0.08, 0, -0.14],
      "upperarm01.L": [-0.16, 0, -0.3],
      "clavicle.R": [-0.04, 0, 0.08],
      "shoulder01.R": [-0.08, 0, 0.14],
      "upperarm01.R": [-0.16, 0, 0.3],
      "lowerarm01.L": [-0.55, 0.18, 0.06],
      "lowerarm01.R": [-0.55, -0.18, -0.06],
      "upperleg01.L": [-1.42, 0.06, 0.08],
      "upperleg01.R": [-1.42, -0.06, -0.08],
      "lowerleg01.L": [1.45, 0, -0.04],
      "lowerleg01.R": [1.45, 0, 0.04],
      "foot.L": [0.06, 0, 0],
      "foot.R": [0.06, 0, 0],
    },
  },
});

const _euler = new THREE.Euler(0, 0, 0, "XYZ");
const _quat = new THREE.Quaternion();
const _identityBind = new THREE.Matrix4();

export class MakeHumanRig {
  /**
   * @param {object} hm08Topology - Full output of generateHM08Topology()
   * @param {object} rigMeta - Loaded data/target-packs/rig-default.json
   * @param {Uint8Array} compressedWeightsBytes - Loaded data/target-packs/rig-default.mhsk
   */
  constructor(hm08Topology, rigMeta, compressedWeightsBytes) {
    this.hm08 = hm08Topology;
    this.rigMeta = rigMeta;
    this.boneDefs = rigMeta.bones;
    this.boneCount = this.boneDefs.length;

    const { skinIndices, skinWeights } = decodeRigWeights(
      compressedWeightsBytes,
      rigMeta.vertexCount,
      rigMeta.rawBytes
    );
    this.baseSkinIndices = skinIndices;
    this.baseSkinWeights = skinWeights;

    // Build topologically ordered THREE.Bone hierarchy
    this.bones = new Array(this.boneCount);
    this.bonesByName = new Map();
    this.boneIndexByName = new Map();
    this.restLocalPositions = new Array(this.boneCount);
    this.headWorldCache = new Float32Array(this.boneCount * 3);

    for (let i = 0; i < this.boneCount; i++) {
      const def = this.boneDefs[i];
      const bone = new THREE.Bone();
      bone.name = def.name;
      this.bones[i] = bone;
      this.bonesByName.set(def.name, bone);
      this.boneIndexByName.set(def.name, i);
      this.restLocalPositions[i] = new THREE.Vector3();

      if (def.parent >= 0) {
        this.bones[def.parent].add(bone);
      }
    }

    this.rootBone = this.bones[0];
    this.skeleton = new THREE.Skeleton(this.bones);
    this.currentPoseState = createDefaultPoseState();
    this.animTime = 0;
    this.lastScale = 0.1;

    // Initial bind pose from unmodified base positions
    this.updateBindPoseFromPositions(hm08Topology.positions, 0.1, 0.81676);
  }

  _resolveEndpoint(ep, posDm, jointCenters) {
    const [strat, ref] = ep;
    if (strat === "C") {
      return jointCenters.get(ref) || [0, 0, 0];
    }
    if (strat === "V") {
      return [posDm[ref * 3], posDm[ref * 3 + 1], posDm[ref * 3 + 2]];
    }
    if (strat === "M") {
      let x = 0, y = 0, z = 0;
      for (let k = 0; k < ref.length; k++) {
        const vi = ref[k];
        x += posDm[vi * 3];
        y += posDm[vi * 3 + 1];
        z += posDm[vi * 3 + 2];
      }
      const inv = 1 / ref.length;
      return [x * inv, y * inv, z * inv];
    }
    return ref;
  }

  /**
   * Recompute all 163 bone rest-pose pivots from the currently morphed HM08 base vertices,
   * rebuild skeleton.boneInverses, and seamlessly re-apply the current Pose!
   */
  updateBindPoseFromPositions(posDm, scale = 0.1, yOffset = 0) {
    this.lastScale = scale;

    // Precompute all 125 joint cube centroids from current morphed positions
    const jointCenters = new Map();
    for (const j of Object.values(this.hm08.joints)) {
      const [start, end] = j.vertexRange;
      let cx = 0, cy = 0, cz = 0;
      const cnt = end - start + 1;
      for (let vi = start; vi <= end; vi++) {
        cx += posDm[vi * 3];
        cy += posDm[vi * 3 + 1];
        cz += posDm[vi * 3 + 2];
      }
      jointCenters.set(j.name, [cx / cnt, cy / cnt, cz / cnt]);
    }

    // Resolve world-space rest head for every bone
    const hw = this.headWorldCache;
    for (let i = 0; i < this.boneCount; i++) {
      const h = this._resolveEndpoint(this.boneDefs[i].head, posDm, jointCenters);
      hw[i * 3] = h[0] * scale;
      hw[i * 3 + 1] = h[1] * scale + yOffset;
      hw[i * 3 + 2] = h[2] * scale;
    }

    // Set exact world-aligned rest local positions and analytical inverse bind matrices.
    // Because every bone starts with identity orientation in character-local space at headWorld[i],
    // its exact bind-pose inverse is simply Translation(-headWorld[i]), completely invariant to
    // any parent group rotation (e.g. turntable rotation)!
    for (let i = 0; i < this.boneCount; i++) {
      const bone = this.bones[i];
      const pIdx = this.boneDefs[i].parent;
      const restPos = this.restLocalPositions[i];
      const hx = hw[i * 3];
      const hy = hw[i * 3 + 1];
      const hz = hw[i * 3 + 2];
      if (pIdx < 0) {
        restPos.set(hx, hy, hz);
      } else {
        restPos.set(
          hx - hw[pIdx * 3],
          hy - hw[pIdx * 3 + 1],
          hz - hw[pIdx * 3 + 2]
        );
      }
      bone.position.copy(restPos);
      bone.quaternion.identity();
      bone.scale.set(1, 1, 1);
      this.skeleton.boneInverses[i].makeTranslation(-hx, -hy, -hz);
    }

    // Immediately re-apply active pose on top of the updated bind pose
    this.applyPose(this.currentPoseState);
  }

  /**
   * Attach skinIndex & skinWeight BufferAttributes to an HM08 BufferGeometry.
   */
  attachSkinningToHM08Geometry(geometry) {
    const info = geometry.userData?.hm08;
    if (!info) throw new Error("Expected BufferGeometry created by createMakeHumanGeometry()");
    const r2b = info.renderToBaseVertex;
    const count = r2b.length;

    const skinIdx = new Uint16Array(count * 4);
    const skinWgt = new Float32Array(count * 4);

    for (let ri = 0; ri < count; ri++) {
      const vi = r2b[ri];
      const src = vi * 4;
      const dst = ri * 4;
      skinIdx[dst] = this.baseSkinIndices[src];
      skinIdx[dst + 1] = this.baseSkinIndices[src + 1];
      skinIdx[dst + 2] = this.baseSkinIndices[src + 2];
      skinIdx[dst + 3] = this.baseSkinIndices[src + 3];
      skinWgt[dst] = this.baseSkinWeights[src];
      skinWgt[dst + 1] = this.baseSkinWeights[src + 1];
      skinWgt[dst + 2] = this.baseSkinWeights[src + 2];
      skinWgt[dst + 3] = this.baseSkinWeights[src + 3];
    }

    geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIdx, 4));
    geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinWgt, 4));
    return geometry;
  }

  /**
   * Compute barycentrically interpolated top-4 skinning attributes for any .mhclo garment/hair mesh.
   *
   * @param {object} mhclo - Parsed MHCLO binding data { v0, v1, v2, w0, w1, w2 }
   * @param {Uint32Array|Uint16Array} renderToOrigVertex - Mapping from render vertex -> OBJ vertex
   */
  attachSkinningToGarmentGeometry(geometry, mhclo, renderToOrigVertex) {
    const origCount = mhclo.vertexCount;
    const origIdx = new Uint16Array(origCount * 4);
    const origWgt = new Float32Array(origCount * 4);
    const accum = new Map();

    const addVert = (baseVi, factor) => {
      if (factor <= 0 || baseVi >= 19158) return;
      const b4 = baseVi * 4;
      for (let s = 0; s < 4; s++) {
        const w = this.baseSkinWeights[b4 + s] * factor;
        if (w <= 1e-6) continue;
        const bi = this.baseSkinIndices[b4 + s];
        accum.set(bi, (accum.get(bi) || 0) + w);
      }
    };

    for (let oi = 0; oi < origCount; oi++) {
      accum.clear();
      const v0 = mhclo.v0[oi];
      const v1 = mhclo.v1[oi];
      const v2 = mhclo.v2[oi];
      const w0 = Math.max(0, mhclo.w0[oi]);
      const w1 = Math.max(0, mhclo.w1[oi]);
      const w2 = Math.max(0, mhclo.w2[oi]);
      const wSum = w0 + w1 + w2;

      if (wSum > 1e-5) {
        addVert(v0, w0 / wSum);
        addVert(v1, w1 / wSum);
        addVert(v2, w2 / wSum);
      } else {
        addVert(v0, 1.0);
      }

      const sorted = [...accum.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
      let normSum = 0;
      for (let k = 0; k < sorted.length; k++) normSum += sorted[k][1];

      const dst = oi * 4;
      if (normSum > 1e-6) {
        for (let k = 0; k < sorted.length; k++) {
          origIdx[dst + k] = sorted[k][0];
          origWgt[dst + k] = sorted[k][1] / normSum;
        }
      } else {
        origIdx[dst] = 0;
        origWgt[dst] = 1;
      }
    }

    const renderCount = renderToOrigVertex.length;
    const rIdx = new Uint16Array(renderCount * 4);
    const rWgt = new Float32Array(renderCount * 4);
    for (let ri = 0; ri < renderCount; ri++) {
      const oi = renderToOrigVertex[ri];
      const src = oi * 4;
      const dst = ri * 4;
      rIdx[dst] = origIdx[src];
      rIdx[dst + 1] = origIdx[src + 1];
      rIdx[dst + 2] = origIdx[src + 2];
      rIdx[dst + 3] = origIdx[src + 3];
      rWgt[dst] = origWgt[src];
      rWgt[dst + 1] = origWgt[src + 1];
      rWgt[dst + 2] = origWgt[src + 2];
      rWgt[dst + 3] = origWgt[src + 3];
    }

    geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(rIdx, 4));
    geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(rWgt, 4));
    return geometry;
  }

  /**
   * Bind any THREE.SkinnedMesh to this shared 163-bone rig.default skeleton.
   */
  bindSkinnedMesh(skinnedMesh) {
    skinnedMesh.bind(this.skeleton, _identityBind);
    skinnedMesh.frustumCulled = false; // prevent false culling on extreme poses
    return skinnedMesh;
  }

  /**
   * Apply a MakeHuman pose preset + interactive joint sliders + optional idle breathing.
   */
  applyPose(poseState, animTime = this.animTime) {
    this.currentPoseState = poseState;
    this.animTime = animTime;

    // 1. Reset all bones to rest local position & identity quaternion
    for (let i = 0; i < this.boneCount; i++) {
      this.bones[i].position.copy(this.restLocalPositions[i]);
      this.bones[i].quaternion.identity();
    }

    const addRot = (boneName, rx, ry, rz) => {
      const b = this.bonesByName.get(boneName);
      if (!b) return;
      _euler.set(rx, ry, rz, "XYZ");
      _quat.setFromEuler(_euler);
      b.quaternion.multiply(_quat);
    };

    // 2. Apply preset rotations + height-proportional root translation
    const preset = MAKEHUMAN_POSE_PRESETS[poseState.preset];
    if (preset) {
      if (preset.rootOffset) {
        // Scale root offset proportionally to character's hip height (rest root Y / ~0.85m)
        const hRatio = Math.max(0.35, this.restLocalPositions[0].y / 0.86);
        this.rootBone.position.x += preset.rootOffset[0] * hRatio;
        this.rootBone.position.y += preset.rootOffset[1] * hRatio;
        this.rootBone.position.z += preset.rootOffset[2] * hRatio;
      }
      for (const [bName, [rx, ry, rz]] of Object.entries(preset.bones)) {
        addRot(bName, rx, ry, rz);
      }
    }

    // 3. Layer interactive joint pose sliders smoothly across anatomical chains
    const s = poseState.sliders || {};
    if (s.headYaw || s.headPitch || s.headTilt) {
      addRot("neck01", (s.headPitch || 0) * 0.35, (s.headYaw || 0) * 0.35, (s.headTilt || 0) * 0.3);
      addRot("head", (s.headPitch || 0) * 0.65, (s.headYaw || 0) * 0.65, (s.headTilt || 0) * 0.7);
    }
    if (s.jawOpen) {
      addRot("jaw", s.jawOpen, 0, 0);
    }
    if (s.spineBend || s.spineTwist || s.spineLean) {
      for (const sp of ["spine05", "spine04", "spine03", "spine02", "spine01"]) {
        addRot(sp, (s.spineBend || 0) * 0.2, (s.spineTwist || 0) * 0.2, (s.spineLean || 0) * 0.2);
      }
    }
    if (s.armRaiseL || s.armSwingL) {
      const r = s.armRaiseL || 0;
      const w = s.armSwingL || 0;
      // Anatomical 4-bone scapulohumeral rhythm (matches rig.default shoulder weights cleanly)
      addRot("clavicle.L", -w * 0.1, 0, r * 0.18);
      addRot("shoulder01.L", -w * 0.22, 0, r * 0.28);
      addRot("upperarm01.L", -w * 0.58, 0, r * 0.44);
      addRot("upperarm02.L", -w * 0.1, 0, r * 0.1);
    }
    if (s.armRaiseR || s.armSwingR) {
      const r = s.armRaiseR || 0;
      const w = s.armSwingR || 0;
      addRot("clavicle.R", -w * 0.1, 0, -r * 0.18);
      addRot("shoulder01.R", -w * 0.22, 0, -r * 0.28);
      addRot("upperarm01.R", -w * 0.58, 0, -r * 0.44);
      addRot("upperarm02.R", -w * 0.1, 0, -r * 0.1);
    }
    if (s.elbowBendL) {
      addRot("lowerarm01.L", -s.elbowBendL, 0, 0);
    }
    if (s.elbowBendR) {
      addRot("lowerarm01.R", -s.elbowBendR, 0, 0);
    }
    if (s.legSwingL) addRot("upperleg01.L", -s.legSwingL, 0, 0);
    if (s.legSwingR) addRot("upperleg01.R", -s.legSwingR, 0, 0);
    if (s.kneeBendL) addRot("lowerleg01.L", s.kneeBendL, 0, 0);
    if (s.kneeBendR) addRot("lowerleg01.R", s.kneeBendR, 0, 0);

    // 4. Optional subtle idle breathing & sway
    if (poseState.breathing) {
      const b = Math.sin(animTime * 1.9);
      const b2 = Math.sin(animTime * 0.95);
      addRot("spine03", -0.018 * b, 0, 0.008 * b2);
      addRot("spine01", -0.02 * b, 0, 0);
      addRot("clavicle.L", 0, 0, 0.02 * b);
      addRot("shoulder01.L", 0, 0, -0.008 * b);
      addRot("clavicle.R", 0, 0, -0.02 * b);
      addRot("shoulder01.R", 0, 0, 0.008 * b);
      addRot("upperarm01.L", 0, 0, -0.012 * b);
      addRot("upperarm01.R", 0, 0, 0.012 * b);
      addRot("head", 0.015 * b, 0.02 * b2, 0);
    }

    this.rootBone.updateMatrixWorld(true);
    this.skeleton.update();
  }
}
