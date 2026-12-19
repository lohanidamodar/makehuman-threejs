# MakeHuman Three.js (`makehuman-threejs`)

[![Powered by Appwrite](https://img.shields.io/badge/Powered%20by-Appwrite-FD366E?logo=appwrite&logoColor=white)](https://appwrite.io)
[![Built with Antigravity & Gemini Neon](https://img.shields.io/badge/Built%20with-Antigravity%20%26%20Gemini%20Neon-4285F4?logo=google&logoColor=white)](https://antigravity.google)
[![Three.js](https://img.shields.io/badge/Three.js-0.175-000000?logo=threedotjs&logoColor=white)](https://threejs.org)
[![Code License: MIT](https://img.shields.io/badge/Code-MIT-38bdf8.svg)](./LICENSE)
[![Assets License: CC0 1.0](https://img.shields.io/badge/Assets-CC0%201.0-34d399.svg)](./data/makehuman-hm08/LICENSE.ASSETS.md)

Open-source, browser-native **MakeHuman HM08** character creation engine & interactive WebGL Studio built in pure **Three.js** — featuring bit-exact HM08 quad topology reconstruction, 250 real-time CC0 morph targets, full 163-bone `rig.default` `SkinnedMesh` posing, and 180+ CC0 clothes & hairstyles.

---

## Highlights

- **Exact HM08 Base Mesh Generator (`src/hm08-topology.js` & `src/hm08-blueprint.js`)**
  - Synchronously reconstructs MakeHuman's entire CC0 `hm08` mesh (`19,158` vertices, `18,486` pure quads, `21,334` UVs, `144` vertex groups, `125` joint cubes, `163` rig bone definitions, and anatomical landmarks) from a **151.3 KB** symmetry-compressed blueprint (`0.0000 dm` max vertex error, exact 59,151-line `.obj` round-trip parity).
- **Real-Time MakeHuman Morph Engine (`src/hm08-morph-engine.js`)**
  - Evaluates **250 CC0 MakeHuman targets** (Macro Gender, Age Baby → Elderly, Muscularity, Weight, Height, Proportions, linked African/Asian/Caucasian Ethnicity + 69 Face, Torso & Limb fine sliders) in `1–4 ms` per frame (`data/target-packs/`, `2.1 MB` total).
- **163-Bone `rig.default` `SkinnedMesh` Engine (`src/hm08-rig.js`)**
  - Morph-aware real-time rebinding: bone pivots and analytical inverse bind matrices automatically adapt to any character morph (from `68 cm` Toddler to `196 cm` Heavyweight).
  - Anatomical 4-bone shoulder chain (`clavicle` → `shoulder01` → `upperarm01` → `upperarm02`), 7 Pose presets, 17 interactive joint sliders, subtle idle breathing, and live `THREE.SkeletonHelper`.
- **`.mhclo` Clothes & Hair Fitting + Layering (`src/hm08-mhclo.js`)**
  - **181 active CC0 1.0 garments & hairstyles** (`36` hairstyles, `30` footwear, `20` suits/outfits, `17` tops, `15` dresses, `15` bottoms/skirts, `11` glasses, `11` gloves, `8` hats, `7` eyebrows, `7` jewelry, `3` socks, `2` facial hair) with WebP-optimized textures (`94.7%` smaller than raw PNGs).
  - Real-time barycentric `.mhclo` refitting (`< 0.5 ms`/garment), automatic `rig.default` skin-weight transfer, MakeHuman `delete_verts` body masking (+ automatic interior hole-filled synthesis for community garments missing `delete_verts`), smart `Top / Bottom` waist tucking/draping, and `Shoes / Socks / Leggings` layering.
- **Exact Quad `.OBJ` Export & Character Preset JSON**
  - Export any morphed character back to Wavefront `.obj` with bit-exact HM08 quad topology, ready for Blender/MPFB2, Unreal, or Unity.

---

## Quick Start (Local Development)

```bash
npm install
npm run serve
# Open http://127.0.0.1:8080/
```

---

## Hosting on Appwrite Sites

This repository builds into a 100% self-hosted static `dist/` bundle (including minified Three.js ESM + `OrbitControls` — zero external CDN dependency) ready for **[Appwrite Sites](https://appwrite.io/products/sites)**:

1. Connect this Git repository in the **Appwrite Console → Sites → Create Site**.
2. Choose **Static** framework preset with:
   - **Install command:** `npm install`
   - **Build command:** `npm run build`
   - **Output directory:** `dist`
3. Deploy — `scripts/build_site.mjs` copies only runtime assets (`index.html`, `src/`, `demo/`, `vendor/three/`, `data/target-packs/`, `data/wardrobe/`) and verifies every manifest & catalog texture before finishing.

To test the production build locally:

```bash
npm run build
python -m http.server 8080 --directory dist --bind 127.0.0.1
```

---

## JavaScript Library API (Three.js)

```js
import * as THREE from "three";
import {
  createMakeHumanBaseMesh,
  generateHM08Topology,
  MakeHumanMorphEngine,
  MakeHumanRig,
  MAKEHUMAN_PRESETS,
  createDefaultPoseState,
  loadWardrobeItemFromURL,
  resolveWardrobeLayering,
} from "./src/index.js";

// 1. Reconstruct exact HM08 base mesh synchronously (no external base.obj fetch required!)
const hm08 = generateHM08Topology();
const bundle = createMakeHumanBaseMesh({
  mode: "anatomy", // 'body' | 'anatomy' | 'bodyAndClothesHelpers' | 'full'
  scale: 0.1,      // HM08 decimeters -> Three.js meters
  centerToGround: true,
});
scene.add(bundle.group);

// 2. Load 250 MakeHuman CC0 morph targets & apply a preset
const manifest = await (await fetch("./data/target-packs/manifest.json")).json();
const morphEngine = new MakeHumanMorphEngine(hm08, manifest);
await morphEngine.loadPacksFromURL("./data/target-packs", ["macro", "face", "torso", "limbs"]);
morphEngine.applyToBundle(bundle, MAKEHUMAN_PRESETS["Athletic Male"]);

// 3. Bind MakeHuman's 163-bone rig.default skeleton
const rigMeta = await (await fetch("./data/target-packs/rig-default.json")).json();
const rigBin = new Uint8Array(await (await fetch("./data/target-packs/rig-default.mhsk")).arrayBuffer());
const rig = new MakeHumanRig(hm08, rigMeta, rigBin);
rig.attachSkinningToHM08Geometry(bundle.geometry);
const skinnedBody = new THREE.SkinnedMesh(bundle.geometry, bundle.mesh.material);
bundle.group.add(rig.rootBone, skinnedBody);
rig.bindSkinnedMesh(skinnedBody);
rig.updateBindPoseFromPositions(bundle.topology.currentBasePositions, 0.1, bundle.topology.yOffset);

const pose = createDefaultPoseState();
pose.preset = "Relaxed Standing";
rig.applyPose(pose);

// 4. Load, refit, skin, and layer any CC0 .mhclo garment or hairstyle
const catalog = await (await fetch("./data/wardrobe/catalog.json")).json();
const suitMeta = catalog.items.find((i) => i.id === "outfit:male_casualsuit01");
const suit = await loadWardrobeItemFromURL("./data/wardrobe", suitMeta);
suit.createMesh(rig);
suit.refit(bundle.topology.currentBasePositions, 0.1, bundle.topology.yOffset);
bundle.group.add(suit.mesh);
resolveWardrobeLayering(bundle.geometry, [suit], { neutralBasePositions: hm08.positions });
```

---

## Project Structure

```text
├── index.html                  # Studio entry point (local dev importmap)
├── demo/
│   ├── studio.css              # Studio stylesheet & Powered by Appwrite badge
│   └── viewer.js               # Interactive 6-tab Three.js character studio
├── src/
│   ├── index.js                # Public ES module exports
│   ├── inflate.js              # Zero-dependency synchronous RFC-1951 raw DEFLATE decoder
│   ├── hm08-blueprint.js       # 151.3 KB symmetry-compressed exact HM08 blueprint
│   ├── hm08-topology.js        # Exact HM08 quad/UV/mirror/landmark reconstruction & OBJ exporter
│   ├── createMakeHumanMesh.js  # Three.js geometry, smooth quad normals & overlay builders
│   ├── hm08-morph-engine.js    # 250-target MakeHuman macro & fine morph evaluator
│   ├── hm08-rig.js             # 163-bone rig.default SkinnedMesh & pose engine
│   └── hm08-mhclo.js           # .mhclo barycentric fitter, auto delete_verts & layering engine
├── data/
│   ├── target-packs/           # Compiled binary morph packs (*.mhtp) & rig-default.mhsk (2.1 MB)
│   ├── wardrobe/               # 181 WebP-optimized CC0 clothes, hairstyles & catalog.json
│   └── makehuman-hm08/         # Upstream MakeHuman CC0 license (raw source packs gitignored)
├── scripts/
│   ├── build_site.mjs          # Self-hosted static dist/ builder for Appwrite Sites
│   ├── download_*.py           # Reproducible upstream CC0 asset downloaders
│   ├── compile_*.py            # Blueprint, morph pack & rig weight binary compilers
│   ├── expand_cc0_wardrobe.py  # Automated CC0 MakeHuman & MPFB2 wardrobe extractor
│   ├── optimize_wardrobe_assets.py # Unreferenced file pruner & WebP texture optimizer
│   └── verify_*.mjs            # Parity, morph & full 181-asset rig/wardrobe test suites
└── docs/
    └── hm08-reverse-engineering.md # Full HM08 topology & compression technical analysis
```

---

## Verification & Reproducible Asset Pipeline

```bash
# Verify 163-bone rig, poses, layering & all 181 CC0 wardrobe/hair assets
npm run verify:wardrobe

# Build production Appwrite Sites bundle into dist/
npm run build

# Full bit-exact HM08 & morph parity tests (after npm run download:base && npm run download:targets)
npm run verify:parity
npm run verify:morph
```

---

## Credits & Licensing

- **Source Code:** Licensed under the [MIT License](./LICENSE).
- **3D Assets & Geometry:** All HM08 base mesh geometry, morph targets, `rig.default` skinning weights, and 181 wardrobe/hairstyle assets are sourced from the [MakeHuman Community](https://www.makehumancommunity.org/) and [MPFB2](https://github.com/makehumancommunity/mpfb2) official **CC0 1.0 Universal** asset repositories (see [LICENSE.ASSETS.md](./data/makehuman-hm08/LICENSE.ASSETS.md)).
- **Hosting:** Powered by [Appwrite](https://appwrite.io).
- **Built with:** Google Antigravity and Gemini Neon.
