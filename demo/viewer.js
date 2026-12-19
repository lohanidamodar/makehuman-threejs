import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  MAKEHUMAN_POSE_PRESETS,
  MAKEHUMAN_PRESETS,
  MakeHumanMorphEngine,
  MakeHumanRig,
  ageSliderToYears,
  createDefaultMorphState,
  createDefaultPoseState,
  createMakeHumanBaseMesh,
  generateHM08Topology,
  loadWardrobeItemFromURL,
  resolveWardrobeLayering,
} from "../src/index.js";

// ---------------------------------------------------------------------------
// DOM References
// ---------------------------------------------------------------------------
const host = document.getElementById("canvas-host");
const statusPill = document.getElementById("statusPill");
const presetSelect = document.getElementById("presetSelect");
const btnRandomize = document.getElementById("btnRandomize");
const btnResetAll = document.getElementById("btnResetAll");
const btnCopyJson = document.getElementById("btnCopyJson");
const btnShareLink = document.getElementById("btnShareLink");
const btnExportObj = document.getElementById("btnExportObj");
const btnTogglePanel = document.getElementById("btnTogglePanel");
const toggleMacroEnabled = document.getElementById("toggleMacroEnabled");
const modeSelect = document.getElementById("modeSelect");
const shadingSelect = document.getElementById("shadingSelect");
const skinSwatchesEl = document.getElementById("skinSwatches");
const hairSwatchesEl = document.getElementById("hairSwatches");
const wardrobeSlotsHost = document.getElementById("wardrobeSlotsHost");
const wardrobeSearch = document.getElementById("wardrobeSearch");
const wardrobeCountBadge = document.getElementById("wardrobeCountBadge");
const equippedSummary = document.getElementById("equippedSummary");
const btnEquipDefault = document.getElementById("btnEquipDefault");
const btnUnequipAll = document.getElementById("btnUnequipAll");
const toggleDeleteVerts = document.getElementById("toggleDeleteVerts");
const topBottomModeSelect = document.getElementById("topBottomModeSelect");
const sockModeSelect = document.getElementById("sockModeSelect");
const posePresetSelect = document.getElementById("posePresetSelect");
const btnResetPose = document.getElementById("btnResetPose");
const toggleBreathing = document.getElementById("toggleBreathing");
const toggleSkeletonHelper = document.getElementById("toggleSkeletonHelper");
const poseSlidersHost = document.getElementById("poseSlidersHost");
const toggleWireframe = document.getElementById("toggleWireframe");
const togglePoles = document.getElementById("togglePoles");
const toggleJoints = document.getElementById("toggleJoints");
const toggleLandmarks = document.getElementById("toggleLandmarks");
const toggleTurntable = document.getElementById("toggleTurntable");
const telHeight = document.getElementById("tel-height");
const telRatio = document.getElementById("tel-ratio");
const telRig = document.getElementById("tel-rig");
const telTopo = document.getElementById("tel-topo");
const telEval = document.getElementById("tel-eval");
const toastEl = document.getElementById("toast");

const MACRO_KEYS = [
  "gender",
  "age",
  "muscle",
  "weight",
  "height",
  "proportions",
  "african",
  "asian",
  "caucasian",
];
const macroInputs = Object.fromEntries(
  MACRO_KEYS.map((k) => [k, document.getElementById(`macro-${k}`)])
);
const macroValueEls = Object.fromEntries(
  MACRO_KEYS.map((k) => [k, document.getElementById(`val-${k}`)])
);

const SKIN_TONES = [
  { name: "Porcelain", hex: 0xf1d2c1 },
  { name: "Fair Warm", hex: 0xe4bfa8 },
  { name: "Light Olive", hex: 0xd8ad8e },
  { name: "Medium Tan", hex: 0xc28f6c },
  { name: "Warm Brown", hex: 0x996545 },
  { name: "Deep Brown", hex: 0x6b432c },
  { name: "Ebony", hex: 0x452b1d },
  { name: "Marble Clay", hex: 0xd4d9e2 },
];

const HAIR_TINTS = [
  { name: "Original Texture", hex: 0xffffff },
  { name: "Jet Black", hex: 0x2a2422 },
  { name: "Dark Espresso", hex: 0x5c4234 },
  { name: "Warm Chestnut", hex: 0x9c6444 },
  { name: "Auburn Copper", hex: 0xc45c38 },
  { name: "Golden Blonde", hex: 0xe8c782 },
  { name: "Silver Ash", hex: 0xc2cbd6 },
  { name: "Indigo Tint", hex: 0x6e85d6 },
];

let currentSkinHex = 0xd8ad8e;
let currentHairTintHex = 0xffffff;

let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2200);
}

// ---------------------------------------------------------------------------
// Three.js Scene & Studio Lighting
// ---------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
host.appendChild(renderer.domElement);

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.01, 50);
camera.position.set(0.18, 1.08, 2.58);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.target.set(0, 0.88, 0);
controls.update();

let camGoalPos = null;
let camGoalTarget = null;
function focusCamera(presetName) {
  const h = lastMeasurements ? lastMeasurements.heightCm / 100 : 1.66;
  if (presetName === "full") {
    camGoalPos = new THREE.Vector3(0.15, h * 0.62, Math.max(1.5, h * 1.54));
    camGoalTarget = new THREE.Vector3(0, h * 0.52, 0);
  } else if (presetName === "face") {
    camGoalPos = new THREE.Vector3(0.05, h * 0.91, Math.max(0.42, h * 0.34));
    camGoalTarget = new THREE.Vector3(0, h * 0.9, 0.04);
  } else if (presetName === "torso") {
    camGoalPos = new THREE.Vector3(0.08, h * 0.72, Math.max(0.75, h * 0.68));
    camGoalTarget = new THREE.Vector3(0, h * 0.68, 0.02);
  } else if (presetName === "side") {
    camGoalPos = new THREE.Vector3(Math.max(1.5, h * 1.5), h * 0.6, 0);
    camGoalTarget = new THREE.Vector3(0, h * 0.52, 0);
  } else if (presetName === "back") {
    camGoalPos = new THREE.Vector3(0, h * 0.62, -Math.max(1.5, h * 1.54));
    camGoalTarget = new THREE.Vector3(0, h * 0.52, 0);
  }
}
controls.addEventListener("start", () => {
  camGoalPos = null;
  camGoalTarget = null;
});

// 3-point neutral atelier photography studio lighting (color-accurate for skin & fabrics)
scene.add(new THREE.HemisphereLight(0xf6f4f0, 0x1d1d22, 0.96));

const keyLight = new THREE.DirectionalLight(0xfff6ec, 2.08);
keyLight.position.set(2.1, 3.2, 2.7);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.camera.near = 0.4;
keyLight.shadow.camera.far = 10;
keyLight.shadow.camera.left = -1.6;
keyLight.shadow.camera.right = 1.6;
keyLight.shadow.camera.top = 2.6;
keyLight.shadow.camera.bottom = -0.3;
keyLight.shadow.bias = -0.0005;
scene.add(keyLight);

const rimLight = new THREE.DirectionalLight(0xc2d8ff, 1.05);
rimLight.position.set(-2.3, 2.2, -2.4);
scene.add(rimLight);

const fillLight = new THREE.DirectionalLight(0xffdec8, 0.56);
fillLight.position.set(-2.1, 0.9, 1.8);
scene.add(fillLight);

// Matte obsidian cyclorama studio floor & subtle architectural grid
const floor = new THREE.Mesh(
  new THREE.CircleGeometry(3.2, 72),
  new THREE.MeshStandardMaterial({ color: 0x111115, roughness: 0.94, metalness: 0.04 })
);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const grid = new THREE.GridHelper(3.4, 34, 0x2b2b33, 0x19191f);
grid.position.y = 0.001;
scene.add(grid);

// Materials
function createUVCheckerTexture() {
  const size = 512;
  const cells = 16;
  const step = size / cells;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      const even = (x + y) % 2 === 0;
      const hue = Math.round((x / cells) * 240);
      ctx.fillStyle = even ? `hsl(${hue}, 58%, 62%)` : `hsl(${hue}, 38%, 24%)`;
      ctx.fillRect(x * step, y * step, step, step);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

const uvCheckerMat = new THREE.MeshStandardMaterial({
  map: createUVCheckerTexture(),
  roughness: 0.55,
  metalness: 0.05,
});
const normalMat = new THREE.MeshNormalMaterial();
const clayMat = new THREE.MeshStandardMaterial({
  color: 0xd0d6e0,
  roughness: 0.62,
  metalness: 0.04,
});

// ---------------------------------------------------------------------------
// Core Character State (HM08 Topology + Morph Engine + 163-Bone Rig + Wardrobe)
// ---------------------------------------------------------------------------
const hm08 = generateHM08Topology();
const textureLoader = new THREE.TextureLoader();

let morphEngine = null;
let rig = null;
let skeletonHelper = null;
let morphState = createDefaultMorphState();
let poseState = createDefaultPoseState();
let currentBundle = null;
let lastMeasurements = null;

// Wardrobe state: slot -> MakeHumanWardrobeItem | null, plus cache by itemId
const wardrobeCatalogById = new Map();
const wardrobeItemCache = new Map();
const equippedBySlot = new Map(); // slot -> MakeHumanWardrobeItem
const slotChipButtons = new Map(); // slot -> Map<itemId|"none", HTMLButtonElement>
const slotCardMeta = new Map(); // slot -> { card, countEl, activeEl, title, defaultCollapsed, items }
const wardrobeGroup = new THREE.Group();
wardrobeGroup.name = "hm08-wardrobe-root";

const fineSliderInputs = new Map();
const fineSliderVals = new Map();
const poseSliderInputs = new Map();
const poseSliderVals = new Map();

function disposeBundle(bundle) {
  if (!bundle) return;
  // Detach shared rig root, skeleton helper, and wardrobe group before disposing bundle
  if (rig && rig.rootBone.parent === bundle.group) bundle.group.remove(rig.rootBone);
  if (skeletonHelper && skeletonHelper.parent === bundle.group) bundle.group.remove(skeletonHelper);
  if (wardrobeGroup.parent === bundle.group) bundle.group.remove(wardrobeGroup);

  scene.remove(bundle.group);
  bundle.group.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m !== uvCheckerMat && m !== normalMat && m !== clayMat) m.dispose();
      }
    }
  });
}

function applySkinColorToBundle() {
  if (!currentBundle || shadingSelect.value !== "skin") return;
  const mats = Array.isArray(currentBundle.mesh.material)
    ? currentBundle.mesh.material
    : [currentBundle.mesh.material];
  const order = currentBundle.topology.groupMaterialOrder;
  for (let i = 0; i < order.length; i++) {
    if (order[i] === "body" && mats[i]) {
      mats[i].color.setHex(currentSkinHex);
      mats[i].roughness = 0.52;
      mats[i].metalness = 0.03;
    }
  }
}

function rebuildMesh() {
  const prevRotY = currentBundle ? currentBundle.group.rotation.y : 0;
  disposeBundle(currentBundle);

  const mode = modeSelect.value;
  const shading = shadingSelect.value;
  let material = null;
  if (shading === "uv") material = uvCheckerMat;
  else if (shading === "normal") material = normalMat;
  else if (shading === "clay") material = clayMat;

  currentBundle = createMakeHumanBaseMesh({
    mode,
    scale: 0.1,
    centerToGround: true,
    splitUVSeams: true,
    includeSymmetryColors: shading === "symmetry",
    material,
    includeQuadWireframe: true,
    includePoles: true,
    includeJoints: true,
    includeLandmarks: true,
  });

  // Upgrade body mesh to a real THREE.SkinnedMesh bound to rig.default when rig is loaded!
  if (rig) {
    rig.attachSkinningToHM08Geometry(currentBundle.geometry);
    const skinnedBody = new THREE.SkinnedMesh(currentBundle.geometry, currentBundle.mesh.material);
    skinnedBody.name = currentBundle.mesh.name;
    skinnedBody.castShadow = true;
    skinnedBody.receiveShadow = true;
    currentBundle.group.remove(currentBundle.mesh);
    currentBundle.group.add(rig.rootBone);
    currentBundle.group.add(skinnedBody);
    rig.bindSkinnedMesh(skinnedBody);
    currentBundle.mesh = skinnedBody;

    if (skeletonHelper) {
      skeletonHelper.visible = toggleSkeletonHelper.checked;
      currentBundle.group.add(skeletonHelper);
    }
  }

  currentBundle.group.add(wardrobeGroup);
  currentBundle.group.rotation.y = prevRotY;

  if (shading === "skin") applySkinColorToBundle();
  scene.add(currentBundle.group);
  syncBodyOcclusionMask();
  syncOverlayVisibility();
  updateMorphs();
}

function syncBodyOcclusionMask() {
  if (!currentBundle) return;
  const active = [...equippedBySlot.values()];
  const needsRefit = resolveWardrobeLayering(currentBundle.geometry, active, {
    enableBodyMask: toggleDeleteVerts.checked,
    sockMode: sockModeSelect.value,
    topBottomMode: topBottomModeSelect ? topBottomModeSelect.value : "auto",
    neutralBasePositions: hm08.positions,
  });
  if (needsRefit) {
    refitAllEquippedWardrobe();
  }
}

function syncOverlayVisibility() {
  if (!currentBundle) return;
  if (currentBundle.wireframe) currentBundle.wireframe.visible = toggleWireframe.checked;
  if (currentBundle.poles) currentBundle.poles.visible = togglePoles.checked;
  if (currentBundle.joints) currentBundle.joints.visible = toggleJoints.checked;
  if (currentBundle.landmarks) currentBundle.landmarks.visible = toggleLandmarks.checked;
  if (skeletonHelper) skeletonHelper.visible = toggleSkeletonHelper.checked;
  if (morphEngine && (togglePoles.checked || toggleJoints.checked || toggleLandmarks.checked)) {
    updateMorphs();
  }
}

let morphRafPending = false;
function scheduleMorphUpdate() {
  if (morphRafPending) return;
  morphRafPending = true;
  requestAnimationFrame(() => {
    morphRafPending = false;
    updateMorphs();
  });
}

function refitAllEquippedWardrobe() {
  if (!currentBundle) return;
  const info = currentBundle.topology;
  const posDm = info.currentBasePositions;
  for (const item of equippedBySlot.values()) {
    item.refit(posDm, info.scale, info.yOffset);
  }
}

function updateMorphs() {
  if (!currentBundle) return;
  const s = currentBundle.topology.stats;
  telTopo.textContent = `${s.V.toLocaleString()}v · ${s.F.toLocaleString()}q`;

  if (morphEngine) {
    lastMeasurements = morphEngine.applyToBundle(currentBundle, morphState, {
      keepFeetOnGround: true,
    });
    telHeight.textContent = `${lastMeasurements.heightCm.toFixed(1)} cm (${lastMeasurements.heightImperial})`;
    telRatio.textContent = `1 : ${lastMeasurements.headRatio.toFixed(1)}`;
    telEval.textContent = `${lastMeasurements.evalMs.toFixed(1)} ms`;
  } else {
    telHeight.textContent = "166.6 cm (5' 6\")";
    telRatio.textContent = "1 : 7.2";
    telEval.textContent = "base";
  }

  // Refit every equipped .mhclo garment & hairstyle onto the newly morphed HM08 positions
  refitAllEquippedWardrobe();

  // Rebind 163-bone rig.default rest pivots to the morphed joints & re-apply active Pose!
  if (rig) {
    const info = currentBundle.topology;
    rig.updateBindPoseFromPositions(info.currentBasePositions, info.scale, info.yOffset);
    syncWireframeSkinning();
  }
}

/**
 * When a non-rest Pose is active AND the exact quad wireframe is visible, deform the quad
 * wireframe vertices on CPU using the live skeleton boneMatrices so the wireframe tracks limbs!
 */
function syncWireframeSkinning() {
  if (!rig || !currentBundle || !currentBundle.wireframe || !currentBundle.wireframe.visible) {
    return;
  }
  const info = currentBundle.topology;
  const pos = info.currentBasePositions;
  const edges = info.quadEdges;
  const lineAttr = currentBundle.wireframe.geometry.getAttribute("position");
  const lineArr = lineAttr.array;
  const scale = info.scale;
  const yOffset = info.yOffset;
  const bm = rig.skeleton.boneMatrices;
  const sIdx = rig.baseSkinIndices;
  const sWgt = rig.baseSkinWeights;

  // Cache skinned base positions per unique vertex index referenced in edges
  const skinnedCache = new Float32Array(19158 * 3);
  const done = new Uint8Array(19158);
  const rotY = currentBundle.group.rotation.y;
  const cosN = Math.cos(-rotY);
  const sinN = Math.sin(-rotY);

  for (let i = 0; i < edges.length; i++) {
    const vi = edges[i];
    if (!done[vi]) {
      done[vi] = 1;
      const vx = pos[vi * 3] * scale;
      const vy = pos[vi * 3 + 1] * scale + yOffset;
      const vz = pos[vi * 3 + 2] * scale;
      let ox = 0, oy = 0, oz = 0;
      const b4 = vi * 4;
      for (let slot = 0; slot < 4; slot++) {
        const w = sWgt[b4 + slot];
        if (w <= 1e-5) continue;
        const mOff = sIdx[b4 + slot] * 16;
        ox += (bm[mOff] * vx + bm[mOff + 4] * vy + bm[mOff + 8] * vz + bm[mOff + 12]) * w;
        oy += (bm[mOff + 1] * vx + bm[mOff + 5] * vy + bm[mOff + 9] * vz + bm[mOff + 13]) * w;
        oz += (bm[mOff + 2] * vx + bm[mOff + 6] * vy + bm[mOff + 10] * vz + bm[mOff + 14]) * w;
      }
      // Convert from world space back into group-local space (compensate turntable rotY)
      skinnedCache[vi * 3] = ox * cosN + oz * sinN;
      skinnedCache[vi * 3 + 1] = oy;
      skinnedCache[vi * 3 + 2] = -ox * sinN + oz * cosN;
    }
    lineArr[i * 3] = skinnedCache[vi * 3];
    lineArr[i * 3 + 1] = skinnedCache[vi * 3 + 1];
    lineArr[i * 3 + 2] = skinnedCache[vi * 3 + 2];
  }
  lineAttr.needsUpdate = true;
}

// ---------------------------------------------------------------------------
// Wardrobe Equip / Unequip Engine
// ---------------------------------------------------------------------------
async function setSlotItem(slot, itemId) {
  // Handle mutual exclusion between full 'outfit', 'dress', and separate 'top'/'bottom'
  if (itemId && slot === "outfit") {
    unequipSlot("dress", false);
    unequipSlot("top", false);
    unequipSlot("bottom", false);
  } else if (itemId && slot === "dress") {
    unequipSlot("outfit", false);
    unequipSlot("top", false);
    unequipSlot("bottom", false);
  } else if (itemId && (slot === "top" || slot === "bottom")) {
    unequipSlot("outfit", false);
    unequipSlot("dress", false);
  }

  if (!itemId) {
    unequipSlot(slot, true);
    return;
  }

  const meta = wardrobeCatalogById.get(itemId);
  if (!meta) return;

  const chip = slotChipButtons.get(slot)?.get(itemId);
  if (chip) chip.classList.add("loading");

  try {
    let item = wardrobeItemCache.get(itemId);
    if (!item) {
      item = await loadWardrobeItemFromURL("/data/wardrobe", meta, textureLoader);
      item.createMesh(rig);
      wardrobeItemCache.set(itemId, item);
    } else if (rig && !(item.mesh instanceof THREE.SkinnedMesh)) {
      item.createMesh(rig);
    }

    unequipSlot(slot, false);
    if (slot === "hair" || slot === "facial_hair") {
      item.material.color.setHex(currentHairTintHex);
    }
    equippedBySlot.set(slot, item);
    wardrobeGroup.add(item.mesh);

    if (currentBundle) {
      const info = currentBundle.topology;
      item.refit(info.currentBasePositions, info.scale, info.yOffset);
    }
    syncBodyOcclusionMask();
    refreshSlotChipActiveStates();
  } catch (err) {
    console.error("Failed to equip wardrobe item:", itemId, err);
    showToast(`Error loading ${meta.name}`);
  } finally {
    if (chip) chip.classList.remove("loading");
  }
}

function unequipSlot(slot, updateMask = true) {
  const existing = equippedBySlot.get(slot);
  if (existing && existing.mesh) {
    wardrobeGroup.remove(existing.mesh);
  }
  equippedBySlot.delete(slot);
  if (updateMask) syncBodyOcclusionMask();
  refreshSlotChipActiveStates();
}

function refreshSlotChipActiveStates() {
  for (const [slot, btnMap] of slotChipButtons.entries()) {
    const activeItem = equippedBySlot.get(slot);
    const activeId = activeItem ? activeItem.meta.id : "none";
    for (const [id, btn] of btnMap.entries()) {
      btn.classList.toggle("active", id === activeId);
    }
    const meta = slotCardMeta.get(slot);
    if (meta && meta.activeEl) {
      meta.activeEl.textContent = activeItem ? activeItem.meta.name : "";
    }
  }

  // Render clickable one-tap unequip pills for currently worn wardrobe pieces
  if (equippedSummary) {
    equippedSummary.innerHTML = "";
    for (const [slot, item] of equippedBySlot.entries()) {
      const pill = document.createElement("button");
      pill.className = "equipped-pill";
      pill.title = `Click to remove ${item.meta.name}`;
      pill.textContent = `${item.meta.name} ×`;
      pill.addEventListener("click", () => setSlotItem(slot, null));
      equippedSummary.appendChild(pill);
    }
  }
}

const SLOT_ORDER = [
  ["hair", "Hairstyles", false],
  ["outfit", "Full Outfits & Suits", false],
  ["dress", "Dresses & Gowns", false],
  ["top", "Tops, Shirts & Sweaters", true],
  ["bottom", "Pants, Shorts & Skirts", true],
  ["shoes", "Footwear & Boots", true],
  ["socks", "Socks & Stockings", true],
  ["eyebrows", "Eyebrows", true],
  ["facial_hair", "Beards & Moustaches", true],
  ["hat", "Hats & Headwear", true],
  ["glasses", "Glasses & Eyewear", true],
  ["gloves", "Gloves", true],
  ["jewelry", "Jewelry & Watches", true],
];

function applyWardrobeFilter(queryRaw) {
  const q = (queryRaw || "").trim().toLowerCase();
  let totalVisible = 0;
  let totalItems = 0;

  for (const [slot, info] of slotCardMeta.entries()) {
    const btnMap = slotChipButtons.get(slot);
    let matched = 0;
    const slotMatch = q && info.title.toLowerCase().includes(q);
    totalItems += info.items.length;

    for (const item of info.items) {
      const btn = btnMap.get(item.id);
      const hit =
        !q ||
        slotMatch ||
        item.name.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q);
      if (btn) btn.classList.toggle("hidden", !hit);
      if (hit) matched++;
    }
    const noneBtn = btnMap.get("none");
    if (noneBtn) noneBtn.classList.toggle("hidden", Boolean(q));

    totalVisible += matched;
    info.card.style.display = matched > 0 || !q ? "" : "none";
    info.countEl.textContent = q ? `${matched}/${info.items.length}` : String(info.items.length);
    if (q) {
      info.card.classList.toggle("collapsed", matched === 0);
    } else {
      info.card.classList.toggle("collapsed", info.defaultCollapsed);
    }
  }

  if (wardrobeCountBadge) {
    wardrobeCountBadge.textContent = q
      ? `${totalVisible} / ${totalItems} matches`
      : `${totalItems} CC0 Items`;
  }
}

if (wardrobeSearch) {
  wardrobeSearch.addEventListener("input", () => applyWardrobeFilter(wardrobeSearch.value));
  wardrobeSearch.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && wardrobeSearch.value) {
      wardrobeSearch.value = "";
      applyWardrobeFilter("");
    }
  });
}

function toggleStudioPanel() {
  const collapsed = document.body.classList.toggle("ui-collapsed");
  if (btnTogglePanel) btnTogglePanel.textContent = collapsed ? "Show UI" : "Hide UI";
}

if (btnTogglePanel) {
  btnTogglePanel.addEventListener("click", toggleStudioPanel);
}

window.addEventListener("keydown", (e) => {
  if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
  if (e.key === "h" || e.key === "H") {
    toggleStudioPanel();
  }
});

function buildWardrobeUI(catalog) {
  wardrobeSlotsHost.innerHTML = "";
  slotChipButtons.clear();
  slotCardMeta.clear();
  wardrobeCatalogById.clear();

  const bySlot = new Map();
  let totalActive = 0;
  for (const item of catalog.items) {
    if (item.slot === "eyes") continue; // body preset already renders eyes
    wardrobeCatalogById.set(item.id, item);
    if (!bySlot.has(item.slot)) bySlot.set(item.slot, []);
    bySlot.get(item.slot).push(item);
    totalActive++;
  }

  if (wardrobeCountBadge) {
    wardrobeCountBadge.textContent = `${totalActive} CC0 Items`;
  }

  for (const [slot, title, defaultCollapsed] of SLOT_ORDER) {
    const items = bySlot.get(slot);
    if (!items || items.length === 0) continue;

    const card = document.createElement("div");
    card.className = "group-card" + (defaultCollapsed ? " collapsed" : "");
    const head = document.createElement("div");
    head.className = "group-head";

    const titleEl = document.createElement("span");
    titleEl.textContent = title;
    const activeEl = document.createElement("span");
    activeEl.className = "slot-active-badge";
    const countEl = document.createElement("span");
    countEl.textContent = String(items.length);
    head.append(titleEl, activeEl, countEl);
    head.addEventListener("click", () => card.classList.toggle("collapsed"));

    const content = document.createElement("div");
    content.className = "group-content";
    const gridEl = document.createElement("div");
    gridEl.className = "chip-grid";

    const btnMap = new Map();
    slotChipButtons.set(slot, btnMap);

    const noneBtn = document.createElement("button");
    noneBtn.className = "chip active";
    noneBtn.textContent = "None";
    noneBtn.addEventListener("click", () => setSlotItem(slot, null));
    btnMap.set("none", noneBtn);
    gridEl.appendChild(noneBtn);

    for (const item of items) {
      const btn = document.createElement("button");
      btn.className = "chip";
      btn.textContent = item.name;
      btn.addEventListener("click", () => {
        const cur = equippedBySlot.get(slot);
        setSlotItem(slot, cur && cur.meta.id === item.id ? null : item.id);
      });
      btnMap.set(item.id, btn);
      gridEl.appendChild(btn);
    }

    content.appendChild(gridEl);
    card.append(head, content);
    wardrobeSlotsHost.appendChild(card);
    slotCardMeta.set(slot, { card, countEl, activeEl, title, defaultCollapsed, items });
  }
}

btnEquipDefault.addEventListener("click", async () => {
  const isFemale = morphState.macro.gender < 0.45;
  await Promise.all([
    setSlotItem("hair", isFemale ? "hair:long01" : "hair:short01"),
    setSlotItem("eyebrows", "eyebrows:eyebrow001"),
    setSlotItem("outfit", isFemale ? "outfit:female_casualsuit01" : "outfit:male_casualsuit01"),
    setSlotItem("shoes", "shoes:shoes02"),
  ]);
  showToast("Equipped casual outfit, shoes, brows & hair");
});

btnUnequipAll.addEventListener("click", () => {
  for (const [slot] of SLOT_ORDER) unequipSlot(slot, false);
  syncBodyOcclusionMask();
  showToast("Removed all clothes & hair");
});

toggleDeleteVerts.addEventListener("change", syncBodyOcclusionMask);
if (topBottomModeSelect) topBottomModeSelect.addEventListener("change", syncBodyOcclusionMask);
sockModeSelect.addEventListener("change", syncBodyOcclusionMask);

// ---------------------------------------------------------------------------
// Pose Controls UI (163-Bone rig.default)
// ---------------------------------------------------------------------------
const POSE_SLIDER_GROUPS = [
  {
    title: "Head & Face",
    sliders: [
      ["headYaw", "Head Turn (L/R)", -1.1, 1.1],
      ["headPitch", "Head Nod (Up/Down)", -0.75, 0.75],
      ["headTilt", "Head Tilt", -0.6, 0.6],
      ["jawOpen", "Jaw Open", 0, 0.55],
    ],
  },
  {
    title: "Spine & Torso",
    sliders: [
      ["spineBend", "Torso Forward / Back", -0.6, 0.85],
      ["spineTwist", "Torso Twist", -0.85, 0.85],
      ["spineLean", "Torso Side Lean", -0.6, 0.6],
    ],
  },
  {
    title: "Arms & Elbows",
    sliders: [
      ["armRaiseL", "Left Arm Raise", -0.65, 2.2],
      ["armRaiseR", "Right Arm Raise", -0.65, 2.2],
      ["armSwingL", "Left Arm Forward / Back", -1.2, 1.8],
      ["armSwingR", "Right Arm Forward / Back", -1.2, 1.8],
      ["elbowBendL", "Left Elbow Bend", 0, 2.2],
      ["elbowBendR", "Right Elbow Bend", 0, 2.2],
    ],
  },
  {
    title: "Legs & Knees",
    sliders: [
      ["legSwingL", "Left Leg Forward / Back", -0.8, 1.6],
      ["legSwingR", "Right Leg Forward / Back", -0.8, 1.6],
      ["kneeBendL", "Left Knee Bend", 0, 2.2],
      ["kneeBendR", "Right Knee Bend", 0, 2.2],
    ],
  },
];

for (const name of Object.keys(MAKEHUMAN_POSE_PRESETS)) {
  const opt = document.createElement("option");
  opt.value = name;
  opt.textContent = name;
  posePresetSelect.appendChild(opt);
}

function buildPoseSlidersUI() {
  poseSlidersHost.innerHTML = "";
  for (const grp of POSE_SLIDER_GROUPS) {
    const card = document.createElement("div");
    card.className = "group-card";
    const head = document.createElement("div");
    head.className = "group-head";
    head.innerHTML = `<span>${grp.title}</span><span>${grp.sliders.length}</span>`;
    head.addEventListener("click", () => card.classList.toggle("collapsed"));

    const content = document.createElement("div");
    content.className = "group-content";

    for (const [key, label, min, max] of grp.sliders) {
      const item = document.createElement("div");
      item.className = "slider-item";
      const meta = document.createElement("div");
      meta.className = "slider-meta";
      const lbl = document.createElement("span");
      lbl.className = "slider-label";
      lbl.textContent = label;
      const valEl = document.createElement("span");
      valEl.className = "slider-val";
      valEl.textContent = "0°";
      meta.append(lbl, valEl);

      const inp = document.createElement("input");
      inp.type = "range";
      inp.min = String(min);
      inp.max = String(max);
      inp.step = "0.02";
      inp.value = "0";
      inp.addEventListener("input", () => {
        const rad = parseFloat(inp.value);
        poseState.sliders[key] = rad;
        valEl.textContent = `${Math.round((rad * 180) / Math.PI)}°`;
        if (rig) {
          rig.applyPose(poseState);
          syncWireframeSkinning();
        }
      });
      inp.addEventListener("dblclick", () => {
        poseState.sliders[key] = 0;
        inp.value = "0";
        valEl.textContent = "0°";
        if (rig) {
          rig.applyPose(poseState);
          syncWireframeSkinning();
        }
      });

      poseSliderInputs.set(key, inp);
      poseSliderVals.set(key, valEl);
      item.append(meta, inp);
      content.appendChild(item);
    }
    card.append(head, content);
    poseSlidersHost.appendChild(card);
  }
}
buildPoseSlidersUI();

function syncPoseUI() {
  posePresetSelect.value = poseState.preset;
  toggleBreathing.checked = poseState.breathing;
  for (const [k, inp] of poseSliderInputs.entries()) {
    const v = poseState.sliders[k] || 0;
    inp.value = String(v);
    poseSliderVals.get(k).textContent = `${Math.round((v * 180) / Math.PI)}°`;
  }
}

posePresetSelect.addEventListener("change", () => {
  poseState.preset = posePresetSelect.value;
  if (rig) {
    rig.applyPose(poseState);
    syncWireframeSkinning();
  }
});

btnResetPose.addEventListener("click", () => {
  poseState = createDefaultPoseState();
  syncPoseUI();
  if (rig) {
    rig.applyPose(poseState);
    syncWireframeSkinning();
  }
  showToast("Reset skeleton to A-Pose (Rest)");
});

toggleBreathing.addEventListener("change", () => {
  poseState.breathing = toggleBreathing.checked;
  if (rig && !poseState.breathing) {
    rig.applyPose(poseState);
    syncWireframeSkinning();
  }
});

toggleSkeletonHelper.addEventListener("change", () => {
  if (skeletonHelper) skeletonHelper.visible = toggleSkeletonHelper.checked;
});

// ---------------------------------------------------------------------------
// Macro, Presets, Fine Sliders, Swatches & Tabs
// ---------------------------------------------------------------------------
function updateMacroLabels() {
  const m = morphState.macro;
  const gPct = Math.round(m.gender * 100);
  macroValueEls.gender.textContent =
    gPct < 45 ? `${100 - gPct}% Female` : gPct > 55 ? `${gPct}% Male` : `${gPct}% Neutral`;
  macroValueEls.age.textContent = `${ageSliderToYears(m.age)} yrs`;
  macroValueEls.muscle.textContent = `${Math.round(m.muscle * 100)}%`;
  macroValueEls.weight.textContent = `${Math.round(m.weight * 100)}%`;
  macroValueEls.height.textContent = `${Math.round(m.height * 100)}%`;
  macroValueEls.proportions.textContent = `${Math.round(m.proportions * 100)}%`;

  const sum = m.african + m.asian + m.caucasian || 1;
  macroValueEls.african.textContent = `${Math.round((m.african / sum) * 100)}%`;
  macroValueEls.asian.textContent = `${Math.round((m.asian / sum) * 100)}%`;
  macroValueEls.caucasian.textContent = `${Math.round((m.caucasian / sum) * 100)}%`;
}

function syncAllInputsFromState() {
  toggleMacroEnabled.checked = morphState.macroEnabled;
  for (const k of MACRO_KEYS) macroInputs[k].value = String(morphState.macro[k]);
  updateMacroLabels();

  for (const [id, input] of fineSliderInputs.entries()) {
    const v = morphState.fine[id] || 0;
    input.value = String(v);
    const lbl = fineSliderVals.get(id);
    if (lbl) lbl.textContent = `${v >= 0 ? "+" : ""}${Math.round(v * 100)}%`;
  }
}

function setLinkedEthnicity(changedKey, newVal) {
  const v = Math.max(0, Math.min(1, newVal));
  const others = ["african", "asian", "caucasian"].filter((k) => k !== changedKey);
  const rem = 1 - v;
  const otherSum = morphState.macro[others[0]] + morphState.macro[others[1]];
  morphState.macro[changedKey] = v;
  if (otherSum > 1e-4) {
    morphState.macro[others[0]] = (morphState.macro[others[0]] / otherSum) * rem;
    morphState.macro[others[1]] = (morphState.macro[others[1]] / otherSum) * rem;
  } else {
    morphState.macro[others[0]] = rem * 0.5;
    morphState.macro[others[1]] = rem * 0.5;
  }
  for (const k of others) macroInputs[k].value = String(morphState.macro[k]);
}

for (const k of MACRO_KEYS) {
  const inp = macroInputs[k];
  inp.addEventListener("input", () => {
    const val = parseFloat(inp.value);
    if (k === "african" || k === "asian" || k === "caucasian") setLinkedEthnicity(k, val);
    else morphState.macro[k] = val;
    if (!morphState.macroEnabled) {
      morphState.macroEnabled = true;
      toggleMacroEnabled.checked = true;
    }
    updateMacroLabels();
    scheduleMorphUpdate();
  });
  inp.addEventListener("dblclick", () => {
    const def = parseFloat(inp.dataset.default);
    if (k === "african" || k === "asian" || k === "caucasian") {
      morphState.macro.african = 1 / 3;
      morphState.macro.asian = 1 / 3;
      morphState.macro.caucasian = 1 / 3;
      syncAllInputsFromState();
    } else {
      morphState.macro[k] = def;
      inp.value = String(def);
      updateMacroLabels();
    }
    scheduleMorphUpdate();
  });
}

toggleMacroEnabled.addEventListener("change", () => {
  morphState.macroEnabled = toggleMacroEnabled.checked;
  scheduleMorphUpdate();
});

for (const name of Object.keys(MAKEHUMAN_PRESETS)) {
  const opt = document.createElement("option");
  opt.value = name;
  opt.textContent = name;
  if (name === "MakeHuman Default Adult") opt.selected = true;
  presetSelect.appendChild(opt);
}

presetSelect.addEventListener("change", () => {
  const preset = MAKEHUMAN_PRESETS[presetSelect.value];
  if (!preset) return;
  morphState = {
    macroEnabled: preset.macroEnabled,
    macro: { ...preset.macro },
    fine: { ...preset.fine },
  };
  syncAllInputsFromState();
  updateMorphs();
  focusCamera("full");
});

btnResetAll.addEventListener("click", () => {
  morphState = createDefaultMorphState();
  presetSelect.value = "MakeHuman Default Adult";
  syncAllInputsFromState();
  updateMorphs();
  focusCamera("full");
  showToast("Reset to MakeHuman Default Adult");
});

btnRandomize.addEventListener("click", () => {
  const rand = (lo, hi) => lo + Math.random() * (hi - lo);
  const r1 = Math.random(), r2 = Math.random(), r3 = Math.random();
  const rs = r1 + r2 + r3;
  morphState.macroEnabled = true;
  morphState.macro = {
    gender: Math.random() < 0.5 ? rand(0.0, 0.25) : rand(0.75, 1.0),
    age: rand(0.28, 0.85),
    muscle: rand(0.25, 0.85),
    weight: rand(0.25, 0.78),
    height: rand(0.38, 0.65),
    proportions: rand(0.35, 0.78),
    african: r1 / rs,
    asian: r2 / rs,
    caucasian: r3 / rs,
  };
  morphState.fine = {};
  if (morphEngine) {
    for (const s of morphEngine.manifest.sliders) {
      if (s.id === "stomach-pregnant-decr-incr") continue;
      if (Math.random() < 0.45) {
        morphState.fine[s.id] = s.bipolar ? rand(-0.35, 0.35) : rand(0, 0.35);
      }
    }
  }
  syncAllInputsFromState();
  updateMorphs();
  showToast("Generated randomized MakeHuman character");
});

// Swatches
for (const tone of SKIN_TONES) {
  const btn = document.createElement("button");
  btn.className = "swatch" + (tone.hex === currentSkinHex ? " active" : "");
  btn.title = tone.name;
  btn.style.background = "#" + tone.hex.toString(16).padStart(6, "0");
  btn.addEventListener("click", () => {
    currentSkinHex = tone.hex;
    for (const el of skinSwatchesEl.children) el.classList.remove("active");
    btn.classList.add("active");
    if (shadingSelect.value !== "skin") {
      shadingSelect.value = "skin";
      rebuildMesh();
    } else {
      applySkinColorToBundle();
    }
  });
  skinSwatchesEl.appendChild(btn);
}

for (const tint of HAIR_TINTS) {
  const btn = document.createElement("button");
  btn.className = "swatch" + (tint.hex === currentHairTintHex ? " active" : "");
  btn.title = tint.name;
  btn.style.background = "#" + tint.hex.toString(16).padStart(6, "0");
  btn.addEventListener("click", () => {
    currentHairTintHex = tint.hex;
    for (const el of hairSwatchesEl.children) el.classList.remove("active");
    btn.classList.add("active");
    const hair = equippedBySlot.get("hair");
    if (hair) hair.material.color.setHex(currentHairTintHex);
    const beard = equippedBySlot.get("facial_hair");
    if (beard) beard.material.color.setHex(currentHairTintHex);
  });
  hairSwatchesEl.appendChild(btn);
}

// Tabs
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const tab = btn.dataset.tab;
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b === btn));
    document.querySelectorAll(".tab-pane").forEach((p) => p.classList.toggle("active", p.id === `pane-${tab}`));
    if (tab === "face") focusCamera("face");
    else if (tab === "macro" || tab === "clothes" || tab === "pose") focusCamera("full");
  });
});

document.querySelectorAll(".cam-btn").forEach((btn) => {
  btn.addEventListener("click", () => focusCamera(btn.dataset.cam));
});

modeSelect.addEventListener("change", rebuildMesh);
shadingSelect.addEventListener("change", rebuildMesh);
toggleWireframe.addEventListener("change", () => {
  syncOverlayVisibility();
  syncWireframeSkinning();
});
togglePoles.addEventListener("change", syncOverlayVisibility);
toggleJoints.addEventListener("change", syncOverlayVisibility);
toggleLandmarks.addEventListener("change", syncOverlayVisibility);

function buildCurrentCharacterPayload() {
  const cleanFine = {};
  for (const [k, v] of Object.entries(morphState.fine)) {
    if (Math.abs(v) > 0.001) cleanFine[k] = Number(v.toFixed(3));
  }
  const cleanPoseSliders = {};
  for (const [k, v] of Object.entries(poseState.sliders || {})) {
    if (Math.abs(v) > 0.001) cleanPoseSliders[k] = Number(v.toFixed(3));
  }
  const equipped = {};
  for (const [slot, item] of equippedBySlot.entries()) equipped[slot] = item.meta.id;
  return {
    basemesh: "hm08",
    macroEnabled: morphState.macroEnabled,
    macro: morphState.macro,
    fine: cleanFine,
    wardrobe: equipped,
    pose: {
      preset: poseState.preset,
      breathing: poseState.breathing,
      sliders: cleanPoseSliders,
    },
    skinTone: "#" + currentSkinHex.toString(16).padStart(6, "0"),
    hairTint: "#" + currentHairTintHex.toString(16).padStart(6, "0"),
  };
}

function encodeBase64Url(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeBase64Url(str) {
  const pad = str.length % 4 === 0 ? "" : "=".repeat(4 - (str.length % 4));
  const b64 = str.replace(/-/g, "+").replace(/_/g, "/") + pad;
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return JSON.parse(new TextDecoder().decode(bytes));
}

btnCopyJson.addEventListener("click", async () => {
  const payload = JSON.stringify(buildCurrentCharacterPayload(), null, 2);
  try {
    await navigator.clipboard.writeText(payload);
    showToast("Copied full character + wardrobe + pose JSON");
  } catch {
    showToast("Clipboard unavailable — use Share Link or Export .OBJ");
  }
});

if (btnShareLink) {
  btnShareLink.addEventListener("click", async () => {
    const encoded = encodeBase64Url(buildCurrentCharacterPayload());
    const shareUrl = `${window.location.origin}/studio?config=${encoded}`;
    try {
      window.history.replaceState(null, "", `/studio?config=${encoded}`);
      await navigator.clipboard.writeText(shareUrl);
      showToast("Copied live 3D Studio share URL!");
    } catch {
      window.history.replaceState(null, "", `/studio?config=${encoded}`);
      showToast("Updated URL bar with shareable character link");
    }
  });
}

btnExportObj.addEventListener("click", () => {
  if (!currentBundle) return;
  const exportMode = modeSelect.value === "full" ? "full" : "body";
  const objText = morphEngine
    ? morphEngine.exportMorphedOBJ({ mode: exportMode, scale: 1.0 })
    : currentBundle.exportOBJ({ mode: exportMode, scale: 1.0 });
  const blob = new Blob([objText], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `makehuman-hm08-morphed-${exportMode}.obj`;
  a.click();
  URL.revokeObjectURL(url);
  showToast(`Exported exact HM08 ${exportMode} .OBJ`);
});

// Fine Slider UI Builder (Face -> pane-face; Torso + Limbs -> pane-body)
function buildFineSliderUI(manifest) {
  const panes = { face: new Map(), body: new Map() };
  for (const s of manifest.sliders) {
    const targetPane = s.pack === "face" ? "face" : "body";
    if (!panes[targetPane].has(s.uiGroup)) panes[targetPane].set(s.uiGroup, []);
    panes[targetPane].get(s.uiGroup).push(s);
  }

  for (const [paneKey, groupMap] of Object.entries(panes)) {
    const pane = document.getElementById(`pane-${paneKey}`);
    pane.innerHTML = "";
    let idx = 0;

    for (const [groupTitle, sliders] of groupMap.entries()) {
      const card = document.createElement("div");
      card.className = "group-card" + (idx >= 2 ? " collapsed" : "");
      idx++;

      const head = document.createElement("div");
      head.className = "group-head";
      head.innerHTML = `<span>${groupTitle}</span><span>${sliders.length}</span>`;
      head.addEventListener("click", () => card.classList.toggle("collapsed"));

      const content = document.createElement("div");
      content.className = "group-content";

      for (const s of sliders) {
        const item = document.createElement("div");
        item.className = "slider-item";
        const meta = document.createElement("div");
        meta.className = "slider-meta";
        const lbl = document.createElement("span");
        lbl.className = "slider-label";
        lbl.textContent = s.label;
        const valEl = document.createElement("span");
        valEl.className = "slider-val";
        valEl.textContent = "+0%";
        meta.append(lbl, valEl);

        const inp = document.createElement("input");
        inp.type = "range";
        inp.min = s.bipolar ? "-1" : "0";
        inp.max = "1";
        inp.step = "0.02";
        inp.value = "0";
        inp.addEventListener("input", () => {
          const v = parseFloat(inp.value);
          morphState.fine[s.id] = v;
          valEl.textContent = `${v >= 0 ? "+" : ""}${Math.round(v * 100)}%`;
          scheduleMorphUpdate();
        });
        inp.addEventListener("dblclick", () => {
          morphState.fine[s.id] = 0;
          inp.value = "0";
          valEl.textContent = "+0%";
          scheduleMorphUpdate();
        });

        fineSliderInputs.set(s.id, inp);
        fineSliderVals.set(s.id, valEl);
        item.append(meta, inp);
        content.appendChild(item);
      }

      card.append(head, content);
      pane.appendChild(card);
    }
  }
}

// ---------------------------------------------------------------------------
// Async Initialization: Base Mesh -> Rig -> Targets -> Wardrobe Catalog
// ---------------------------------------------------------------------------
rebuildMesh();
syncAllInputsFromState();

async function initStudio() {
  try {
    statusPill.textContent = "Loading rig & targets...";
    const [manifestResp, rigMetaResp, rigBinResp, wardrobeCatResp] = await Promise.all([
      fetch("/data/target-packs/manifest.json"),
      fetch("/data/target-packs/rig-default.json"),
      fetch("/data/target-packs/rig-default.mhsk"),
      fetch("/data/wardrobe/catalog.json"),
    ]);

    const manifest = await manifestResp.json();
    const rigMeta = await rigMetaResp.json();
    const rigBytes = new Uint8Array(await rigBinResp.arrayBuffer());
    const wardrobeCatalog = await wardrobeCatResp.json();

    // 1. Initialize 163-bone rig.default & upgrade mesh to SkinnedMesh
    rig = new MakeHumanRig(hm08, rigMeta, rigBytes);
    skeletonHelper = new THREE.SkeletonHelper(rig.rootBone);
    skeletonHelper.visible = toggleSkeletonHelper.checked;
    telRig.textContent = `${rig.boneCount} Bones`;
    rebuildMesh();

    // 2. Build Fine Sliders & Wardrobe UI
    buildFineSliderUI(manifest);
    buildWardrobeUI(wardrobeCatalog);

    // 3. Load all 250 MakeHuman CC0 morph targets
    const engine = new MakeHumanMorphEngine(hm08, manifest);
    await engine.loadPacksFromURL("/data/target-packs", ["macro"]);
    morphEngine = engine;
    updateMorphs();
    await engine.loadPacksFromURL("/data/target-packs", ["face", "torso", "limbs"]);

    // 4. Hydrate from URL (?config=<base64url> or ?preset=<name>) if present (e.g. from MCP design_character!)
    const params = new URLSearchParams(window.location.search);
    const configParam = params.get("config");
    const presetParam = params.get("preset");
    let hydratedFromUrl = false;

    if (configParam) {
      try {
        const cfg = decodeBase64Url(configParam);
        if (typeof cfg.macroEnabled === "boolean") morphState.macroEnabled = cfg.macroEnabled;
        if (cfg.macro && typeof cfg.macro === "object") {
          morphState.macro = { ...morphState.macro, ...cfg.macro };
        }
        if (cfg.fine && typeof cfg.fine === "object") {
          morphState.fine = { ...cfg.fine };
        }
        if (typeof cfg.skinTone === "string" && /^#?[0-9a-f]{6}$/i.test(cfg.skinTone)) {
          currentSkinHex = parseInt(cfg.skinTone.replace("#", ""), 16);
          applySkinColorToBundle();
        }
        if (typeof cfg.hairTint === "string" && /^#?[0-9a-f]{6}$/i.test(cfg.hairTint)) {
          currentHairTintHex = parseInt(cfg.hairTint.replace("#", ""), 16);
        }
        if (cfg.wardrobe && typeof cfg.wardrobe === "object") {
          const equipTasks = [];
          for (const [slot, itemId] of Object.entries(cfg.wardrobe)) {
            if (itemId && wardrobeCatalogById.has(itemId)) {
              equipTasks.push(setSlotItem(wardrobeCatalogById.get(itemId).slot || slot, itemId));
            }
          }
          await Promise.all(equipTasks);
        }
        if (cfg.pose && typeof cfg.pose === "object") {
          poseState = createDefaultPoseState();
          if (cfg.pose.preset && MAKEHUMAN_POSE_PRESETS[cfg.pose.preset]) {
            poseState.preset = cfg.pose.preset;
          }
          if (typeof cfg.pose.breathing === "boolean") poseState.breathing = cfg.pose.breathing;
          if (cfg.pose.sliders && typeof cfg.pose.sliders === "object") {
            poseState.sliders = { ...poseState.sliders, ...cfg.pose.sliders };
          }
        } else {
          poseState.preset = "Relaxed Standing";
          poseState.breathing = true;
        }
        hydratedFromUrl = true;
        showToast("Loaded character from URL / MCP config");
      } catch (cfgErr) {
        console.warn("Invalid ?config query parameter:", cfgErr);
      }
    } else if (presetParam) {
      const matchKey = Object.keys(MAKEHUMAN_PRESETS).find(
        (k) => k.toLowerCase() === presetParam.trim().toLowerCase()
      );
      if (matchKey) {
        const p = MAKEHUMAN_PRESETS[matchKey];
        morphState = { macroEnabled: p.macroEnabled, macro: { ...p.macro }, fine: { ...(p.fine || {}) } };
        presetSelect.value = matchKey;
        const isFemale = morphState.macro.gender < 0.45;
        await Promise.all([
          setSlotItem("hair", isFemale ? "hair:long01" : "hair:short01"),
          setSlotItem("eyebrows", "eyebrows:eyebrow001"),
          setSlotItem("outfit", isFemale ? "outfit:female_casualsuit01" : "outfit:male_casualsuit01"),
          setSlotItem("shoes", "shoes:shoes02"),
        ]);
        poseState.preset = "Relaxed Standing";
        poseState.breathing = true;
        hydratedFromUrl = true;
        showToast(`Loaded preset: ${matchKey}`);
      }
    }

    if (!hydratedFromUrl) {
      // Default starter look (hair + eyebrows + casual outfit + sneakers)
      await Promise.all([
        setSlotItem("hair", "hair:short01"),
        setSlotItem("eyebrows", "eyebrows:eyebrow001"),
        setSlotItem("outfit", "outfit:male_casualsuit01"),
        setSlotItem("shoes", "shoes:shoes02"),
      ]);
      poseState.preset = "Relaxed Standing";
      poseState.breathing = true;
    }

    syncPoseUI();
    rig.applyPose(poseState);
    syncWireframeSkinning();

    statusPill.textContent = `${wardrobeCatalogById.size} Assets · 163 Bones`;
    statusPill.classList.add("ready");
    syncAllInputsFromState();
    updateMorphs();
    focusCamera("full");
  } catch (err) {
    console.error("Studio initialization error:", err);
    statusPill.textContent = "Init Error";
    showToast("Init error: " + err.message);
  }
}

initStudio();

// ---------------------------------------------------------------------------
// Render Loop (60 FPS + Optional Live Breathing + Smooth Camera)
// ---------------------------------------------------------------------------
window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);

  if (camGoalPos && camGoalTarget) {
    camera.position.lerp(camGoalPos, 0.12);
    controls.target.lerp(camGoalTarget, 0.12);
    if (camera.position.distanceTo(camGoalPos) < 0.005) {
      camera.position.copy(camGoalPos);
      controls.target.copy(camGoalTarget);
      camGoalPos = null;
      camGoalTarget = null;
    }
  }

  if (rig && poseState.breathing) {
    rig.applyPose(poseState, rig.animTime + dt);
    if (toggleWireframe.checked) syncWireframeSkinning();
  }

  if (toggleTurntable.checked && currentBundle) {
    currentBundle.group.rotation.y += 0.006;
  }

  controls.update();
  renderer.render(scene, camera);
}
animate();
