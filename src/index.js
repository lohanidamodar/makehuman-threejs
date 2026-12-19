/**
 * MakeHuman HM08 Reverse-Engineered Exact Three.js Generator (CC0 1.0)
 */

export {
  HM08_BODY_HEIGHT_DM,
  HM08_BODY_MAX_Y_DM,
  HM08_BODY_MIN_Y_DM,
  HM08_PRESETS,
  applyBaseVertexDisplacements,
  computeTopologicalQuadNormals,
  createJointAndSkeletonOverlay,
  createLandmarkOverlay,
  createMakeHumanBaseMesh,
  createMakeHumanGeometry,
  createPoleMarkers,
  createQuadWireframe,
} from "./createMakeHumanMesh.js";

export {
  exportHM08ToOBJ,
  extractSubmeshTopology,
  generateHM08Topology,
  getVertexGroupIndices,
} from "./hm08-topology.js";

export {
  HM08_CONFIG,
  HM08_DEFAULT_RIG_BONES,
  HM08_GROUP_NAMES,
  HM08_META,
  HM08_VERTEX_GROUP_NAMES,
} from "./hm08-blueprint.js";

export {
  MAKEHUMAN_PRESETS,
  MakeHumanMorphEngine,
  ageSliderToYears,
  createDefaultMorphState,
  decodeTargetPack,
} from "./hm08-morph-engine.js";

export {
  MAKEHUMAN_POSE_PRESETS,
  MakeHumanRig,
  createDefaultPoseState,
  decodeRigWeights,
} from "./hm08-rig.js";

export {
  MakeHumanWardrobeItem,
  applyBodyDeleteVertsMask,
  getEffectiveDeleteVerts,
  loadWardrobeItemFromURL,
  parseGarmentOBJ,
  parseMHCLO,
  parseMHMAT,
  resolveWardrobeLayering,
} from "./hm08-mhclo.js";
