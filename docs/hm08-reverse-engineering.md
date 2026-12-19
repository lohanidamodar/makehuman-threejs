# MakeHuman HM08 Base Mesh — Reverse Engineering Report

This document summarizes the exact structural, geometric, and topological reverse engineering of MakeHuman's CC0-licensed **`hm08`** base mesh (`base.obj`) and official MPFB2 metadata (`hm08.mirror`, `basemesh_vertex_groups.json`, `hm08_config.json`, `basemesh_face_to_vertex_table.json`, `rig.default.json`).

## 1. Source & Licensing

- **Base Mesh Version**: `hm08` (SHA-256 `8e761e6624b8...`, 1,749,303 bytes)
- **License**: **CC0 1.0 Universal (Public Domain Dedication)** — explicitly released under CC0 by MakeHuman Community (`makehumancommunity/makehuman` and `makehumancommunity/mpfb2`).
- **Coordinate Convention**:
  - Right-handed **Y-up**, **+Z forward**, **-X character's right**, **+X character's left** (native Three.js convention!).
  - **Units**: **decimeters** (`1.0` HM08 unit = `0.1 m` = `10 cm`).
  - **Body Bounding Box** (`verts 0..13379`):
    - `X`: `[-4.9627, +4.9627]` dm (arm span `0.9925 m` in neutral A-pose)
    - `Y`: `[-8.1676, +8.4913]` dm (standing height `1.6659 m`, origin near pelvis)
    - `Z`: `[-1.0154, +3.2147]` dm (depth `0.4230 m`)
  - **Fixed-Point Precision**:
    - All `57,474` vertex coordinates (`19,158 × 3`) have **exact 4-decimal precision** (`0.0001 dm = 0.01 mm`).
    - All `42,668` UV coordinates (`21,334 × 2`) have **exact 6-decimal precision** (`1e-6`).

---

## 2. Exact 14-Block Vertex & Quad Layout

Every single vertex (`0..19157`) and quad (`0..18485`) in `base.obj` belongs to one of 14 contiguous vertex blocks (zero unused vertices, zero triangles, zero n-gons — **100% pure quads**):

| Vertex Range | Verts | Quads | Group(s) | Symmetry Structure |
|---|---:|---:|---|---|
| `0..13379` | 13,380 | 13,378 | `body` | 6,596 R + 188 M, then sequential 6,596 L mirror |
| `13380..13605` | 226 | 224 | `helper-tongue` | 100 R + 26 M, sequential L mirror |
| `13606..14597` | 992 | 744 | 124 `joint-*` cubes | 124 × (8 verts, 6 quads); 55 L/R pairs + 14 midline |
| `14598..14669` | 72 | 70 | `helper-l-eye` | Perfect quad sphere (`R = 0.14955 dm`) |
| `14670..14741` | 72 | 70 | `helper-r-eye` | Exact X-mirror of `helper-l-eye` |
| `14742..14866` | 125 | 92 | `helper-l-eyelashes-1/2` | Left upper/lower eyelash strips |
| `14867..14991` | 125 | 92 | `helper-r-eyelashes-1/2` | Exact X-mirror of left eyelashes |
| `14992..15059` | 68 | 48 | `helper-lower-teeth` | 32 R + 4 M, sequential L mirror |
| `15060..15127` | 68 | 48 | `helper-upper-teeth` | 32 R + 4 M, sequential L mirror |
| `15128..15327` | 200 | 182 | `helper-genital` | 87 R + 26 M + 87 L |
| `15328..18001` | 2,674 | 2,650 | `helper-tights` | 1,304 R + 66 M, sequential L mirror |
| `18002..18721` | 720 | 684 | `helper-skirt` | 340 R + 40 M, sequential L mirror |
| `18722..19149` | 428 | 198 | `helper-hair` | 214 R + 214 L disconnected hair guide sheets |
| `19150..19157` | 8 | 6 | `joint-ground` | 125th joint cube (midline floor anchor) |
| **Total** | **19,158** | **18,486** | **139 unique OBJ groups** | **9,402 R + 354 M + 9,402 L** |

---

## 3. Body Manifold Topology (`verts 0..13379`, `faces 0..13377`)

The visible human body (`body`) is a mathematically clean, production-grade subdivision surface:

- **Vertices ($V$)**: `13,380`
- **Unique Undirected Edges ($E$)**: `26,756` (every edge is incident to **exactly 2 quads** — 100% 2-manifold, 0 boundary loops, 0 non-manifold edges)
- **Faces ($F$)**: `13,378` pure quads (`26,756` triangles when split)
- **Connected Components**: `1` (eye sockets, nostrils, and mouth cavity are closed interior shells)
- **Euler Characteristic**: $\chi = V - E + F = 13380 - 26756 + 13378 = 2$ (watertight topological sphere, **genus 0**)
- **Signed Volume**: `+54.895 dm³` (`54.90 L`, 100% consistent outward CCW face winding)
- **Vertex Valence Distribution & Gauss–Bonnet Pole Balance**:
  - **4-valent (regular grid)**: `13,060` (`97.61%`)
  - **3-valent (N-poles)**: `164`
  - **5-valent (E-poles)**: `156`
  - **Other valences**: `0`
  - Discrete Gauss–Bonnet check: $\sum_v (4 - \deg(v)) = 164(+1) + 156(-1) = 8 = 4\chi$
- **Anatomical Distribution of Poles**:
  - **Arms / Hands** (finger webbing & nails): `64` N-poles, `56` E-poles
  - **Feet / Toes** (toe webbing & nails): `50` N-poles, `42` E-poles
  - **Head / Face / Neck** (eyes, nose, lips, ears): `38` N-poles, `34` E-poles
  - **Torso / Pelvis** (shoulders, chest, groin): `12` N-poles, `24` E-poles
  - **Legs**: `0` poles (pure structured quad cylinder loops)
- **Dual Quad Chords (Face Loops)**: The 13,378 body quads partition into `624` closed dual face-loops (min length `8`, median `14`, max `1,408` quads).

---

## 4. Exact Bilateral Symmetry Laws

1. **Zero-Error Coordinate Mirroring**: Across all `19,158` vertices, `hm08.mirror` satisfies:
   - `x === 0` if and only if the vertex is midline (`354` vertices, `side === 'm'`).
   - `x < 0` iff `side === 'r'` (`9,402` vertices), `x > 0` iff `side === 'l'` (`9,402` vertices).
   - For every pair `(i, mirror[i])`: `v[mirror[i]] === (-v[i].x, v[i].y, v[i].z)` with **`0.0000` error** (bit-exact across all 3 axes!).
2. **Sequential Mirror Modifier Signature**: In 9 of 11 non-joint vertex blocks (including `body`), vertices `[6784..13379]` are literally the exact ordered mirror of every `x < 0` vertex in `[0..6783]` — proving the mesh was authored as a single half-mesh and finalized with Blender's Mirror Modifier.
3. **Exact Face Mirroring**:
   - Every single one of the `17,736` non-joint quads comes in an exact L/R mirror pair (`8,868` pairs, zero unmatched faces, zero centerline non-joint faces).
   - All `60` self-mirrored centerline faces are exclusively the 4 side faces of the `15` midline `joint-*` cubes (`15 × 4 = 60`).
   - Mirrored quads obey Blender's exact winding reversal keeping corner 0 anchored:
     `(a, b, c, d) -> (mirror[a], mirror[d], mirror[c], mirror[b])` (up to cyclic corner rotation on 3.8% of faces, recorded losslessly in 2 bits per canonical face).
   - Because diagonal `(0, 2)` maps to `(mirror[0], mirror[2])`, standard quad triangulation `(0,1,2) + (0,2,3)` automatically produces **symmetrically mirrored triangle diagonals** on left and right sides!

---

## 5. UV Layout & Seam Topology

- `21,334` unique UV coordinates (`0..14516` exclusively for `body`, `14517..21333` for helpers and joints).
- Out of `73,944` quad corners (`18,486 × 4`), **`69,943` (94.59%)** map to each vertex's single primary UV index; only `4,001` corners (`5.41%`) lie along UV seams and require per-corner seam overrides.
- In Three.js (`createMakeHumanGeometry`), smooth normals are computed **first on the unsplit topological quad manifold** (using diagonal cross products `(p2 - p0) × (p3 - p1)` to eliminate triangulation bias) and then transferred to UV-seam-split render vertices — achieving both **0% UV distortion** and **0 shading creases across UV cuts**.

---

## 6. Exact Three.js Reconstruction Algorithm

Rather than embedding 1.75 MB of raw Wavefront `.obj` text, `scripts/compile_blueprint.py` and `src/hm08-topology.js` reconstruct HM08 directly from its reverse-engineered topological laws:

1. **Mirror Table Expansion**: RLE-decodes the 19,158-entry bilateral mirror map (`1.37 KB` compressed).
2. **Half-Mesh Quad Synthesis**: Decodes only the `9,273` canonical quads and procedurally synthesizes all `9,213` mirrored quads via Blender's mirror-winding operator.
3. **Topological Quad-Parallelogram Vertex Reconstruction**: Runs a deterministic BFS over the reconstructed canonical quad graph (`9,756` canonical vertices). For `8,211` vertices (`84.2%`), predicts `P_pred(d) = P(a) + P(c) - P(b)` from the 3 already-known corners of an incident quad and adds the tiny integer residual (median `0.54 mm`). Then synthesizes all `9,402` left-half vertices with zero stored data via `(-x, y, z)`.
4. **Topological UV-Parallelogram Reconstruction**: Decodes the primary-UV + sparse seam-override table (`4,001` seam overrides), then runs deterministic BFS parallelogram prediction across the UV quad graph (`17,623` parallelogram hits out of `21,334` UVs).
5. **Metadata & Skeleton Resolution**: Restores all `172` OBJ group runs, `144` vertex groups, `125` joint helper cube centroids, `hm08_config.json` anatomical extrema anchors, and `163` default rig bones anchored directly to the reconstructed cubes and vertex indices.

**Total lossless compressed payload**: `151.3 KB` (`11.5×` smaller than `base.obj` alone, reconstructing all `19,158` verts, `18,486` quads, and `21,334` UVs in ~35 ms synchronously in pure JavaScript with **`0.0000` coordinate error** and **100% character-for-character `.obj` round-trip parity**).
