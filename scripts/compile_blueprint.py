#!/usr/bin/env python3
"""Compile MakeHuman HM08 CC0 assets into a compact, 100% lossless reverse-engineered JS blueprint.

The blueprint leverages the exact structural laws reverse-engineered from HM08:
1. Exact fixed-point geometry: vertices at 0.0001 dm (0.01 mm), UVs at 1e-6.
2. Exact bilateral mirror symmetry: only the 9,756 canonical vertices (R + midline)
   and 9,273 canonical quads (half + 60 centerline joint faces) are stored; the other
   9,402 vertices and 9,213 quads are synthesized procedurally by exact X-mirroring
   and Blender's winding reversal (m[a], m[d], m[c], m[b]).
3. Topological quad-parallelogram prediction: canonical 3D vertices and 2D UVs are
   predicted along deterministic BFS traversal over the reconstructed quad manifold
   using P_pred(d) = P(a) + P(c) - P(b), storing only small integer residuals.
4. Sparse UV-seam overrides: 94.6% of quad corners match each vertex's primary UV;
   only the 4,001 seam corners are stored explicitly.
5. Complete CC0 metadata preservation: 172 OBJ group runs, 144 vertex groups,
   hm08_config.json anatomical dimension anchors, and default rig bone definitions.
"""

from __future__ import annotations

import base64
import json
import zlib
from collections import Counter, defaultdict, deque
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data" / "makehuman-hm08"
OUT_JS = ROOT / "src" / "hm08-blueprint.js"


def encode_uvarints(nums: list[int]) -> bytes:
    out = bytearray()
    for u in nums:
        if u < 0:
            raise ValueError(f"Negative value {u} in uvarint stream")
        while u >= 0x80:
            out.append((u & 0x7F) | 0x80)
            u >>= 7
        out.append(u)
    return bytes(out)


def encode_svarints(nums: list[int]) -> bytes:
    out = bytearray()
    for n in nums:
        u = (-2 * n - 1) if n < 0 else (2 * n)
        while u >= 0x80:
            out.append((u & 0x7F) | 0x80)
            u >>= 7
        out.append(u)
    return bytes(out)


def raw_deflate(data: bytes) -> bytes:
    comp = zlib.compressobj(level=9, method=zlib.DEFLATED, wbits=-15)
    return comp.compress(data) + comp.flush()


def parse_obj(path: Path):
    verts: list[tuple[int, int, int]] = []
    uvs: list[tuple[int, int]] = []
    faces: list[tuple[str, list[tuple[int, int]]]] = []
    group_runs: list[list] = []
    cur_group = "default"

    with path.open("r", encoding="utf-8") as f:
        for raw in f:
            line = raw.strip()
            if not line or line.startswith("#"):
                continue
            p = line.split()
            tag = p[0]
            if tag == "v":
                verts.append(
                    (
                        int(round(float(p[1]) * 10000)),
                        int(round(float(p[2]) * 10000)),
                        int(round(float(p[3]) * 10000)),
                    )
                )
            elif tag == "vt":
                uvs.append(
                    (
                        int(round(float(p[1]) * 1000000)),
                        int(round(float(p[2]) * 1000000)),
                    )
                )
            elif tag == "g":
                cur_group = " ".join(p[1:])
                group_runs.append([cur_group, len(faces), 0])
            elif tag == "f":
                corners = []
                for tok in p[1:]:
                    vi_s, vti_s = tok.split("/")
                    corners.append((int(vi_s) - 1, int(vti_s) - 1))
                assert len(corners) == 4, f"Expected pure quad, got {len(corners)}"
                faces.append((cur_group, corners))
                group_runs[-1][2] += 1

    return verts, uvs, faces, group_runs


def load_mirror(path: Path, verts: list[tuple[int, int, int]]):
    n = len(verts)
    mirror = [0] * n
    side = [""] * n
    with path.open("r", encoding="utf-8") as f:
        for line in f:
            a_s, b_s, s = line.strip().split()
            a, b = int(a_s), int(b_s)
            mirror[a] = b
            side[a] = s

    # Verify exact mathematical invariants
    for i in range(n):
        j = mirror[i]
        assert mirror[j] == i, f"Mirror not involutive at {i}"
        xi, yi, zi = verts[i]
        xj, yj, zj = verts[j]
        assert xi == -xj and yi == yj and zi == zj, f"Asymmetry at {i}<->{j}"
        expected_side = "m" if xi == 0 else ("r" if xi < 0 else "l")
        assert side[i] == expected_side, f"Side mismatch at {i}: {side[i]} vs {expected_side}"

    return mirror, side


def compile_blueprint() -> None:
    verts, uvs, faces, group_runs = parse_obj(DATA_DIR / "base.obj")
    mirror, side = load_mirror(DATA_DIR / "hm08.mirror", verts)
    vgroups = json.loads((DATA_DIR / "basemesh_vertex_groups.json").read_text(encoding="utf-8"))
    config = json.loads((DATA_DIR / "hm08_config.json").read_text(encoding="utf-8"))
    rig_raw = json.loads((DATA_DIR / "rig.default.json").read_text(encoding="utf-8"))

    V = len(verts)
    F = len(faces)
    UV = len(uvs)
    assert V == 19158 and F == 18486 and UV == 21334

    # ------------------------------------------------------------------
    # 1. Mirror map RLE: runs of (delta = mirror[i] - i, run_length)
    # ------------------------------------------------------------------
    mirror_runs: list[tuple[int, int]] = []
    cur_d = None
    cur_len = 0
    for i in range(V):
        d = mirror[i] - i
        if d == cur_d:
            cur_len += 1
        else:
            if cur_len > 0:
                mirror_runs.append((cur_d, cur_len))
            cur_d = d
            cur_len = 1
    if cur_len > 0:
        mirror_runs.append((cur_d, cur_len))

    mirror_stream = (
        encode_uvarints([len(mirror_runs)])
        + encode_svarints([d for d, _ in mirror_runs])
        + encode_uvarints([ln for _, ln in mirror_runs])
    )

    # ------------------------------------------------------------------
    # 2. Canonical Quads + Mirror Pairing + Rotation Offset
    # ------------------------------------------------------------------
    # Build canonical lookup for face mirroring
    face_lookup: dict[tuple[int, int, int, int], tuple[int, tuple[int, int, int, int]]] = {}
    for fi, (_, cs) in enumerate(faces):
        fv = (cs[0][0], cs[1][0], cs[2][0], cs[3][0])
        m = min(fv)
        k = fv.index(m)
        canon_key = fv[k:] + fv[:k]
        face_lookup[canon_key] = (fi, fv)

    canon_faces = []  # (fi, mfi, rot, (v0, v1, v2, v3))
    for fi, (_, cs) in enumerate(faces):
        fv = (cs[0][0], cs[1][0], cs[2][0], cs[3][0])
        # Blender mirror reverses winding while keeping corner 0 fixed:
        rev0 = (mirror[fv[0]], mirror[fv[3]], mirror[fv[2]], mirror[fv[1]])
        m = min(rev0)
        k = rev0.index(m)
        mfi, actual_mfv = face_lookup[rev0[k:] + rev0[:k]]
        if fi <= mfi:
            if fi == mfi:
                rot = 0
            else:
                rot = next(r for r in range(4) if rev0[r:] + rev0[:r] == actual_mfv)
            canon_faces.append((fi, mfi, rot, fv))

    CF = len(canon_faces)
    assert CF == 9273

    fi_deltas = []
    mfi_deltas = []
    rots = bytearray()
    q0_d, q1_d, q2_d, q3_d = [], [], [], []
    prev_fi = 0
    prev_mfi = 0
    prev_v0 = 0
    for fi, mfi, rot, (v0, v1, v2, v3) in canon_faces:
        fi_deltas.append(fi - prev_fi)
        mfi_deltas.append(mfi - prev_mfi)
        rots.append(rot)
        q0_d.append(v0 - prev_v0)
        q1_d.append(v1 - v0)
        q2_d.append(v2 - v1)
        q3_d.append(v3 - v2)
        prev_fi = fi
        prev_mfi = mfi
        prev_v0 = v0

    # Pack 2-bit rotations into bytes (4 rots per byte)
    rot_packed = bytearray((CF + 3) // 4)
    for idx, r in enumerate(rots):
        rot_packed[idx >> 2] |= (r & 3) << ((idx & 3) * 2)

    quad_stream = (
        encode_uvarints([CF])
        + encode_uvarints(fi_deltas)
        + encode_svarints(mfi_deltas)
        + bytes(rot_packed)
        + encode_svarints(q0_d)
        + encode_svarints(q1_d)
        + encode_svarints(q2_d)
        + encode_svarints(q3_d)
    )

    # ------------------------------------------------------------------
    # 3. Canonical 3D Vertices via Deterministic BFS Quad Parallelogram Predictor
    # ------------------------------------------------------------------
    # Build deterministic vertex->quad-corner adjacency in ascending face order
    adj_quads: list[list[tuple[int, int, int]]] = [[] for _ in range(V)]
    for fi, (_, cs) in enumerate(faces):
        vs = (cs[0][0], cs[1][0], cs[2][0], cs[3][0])
        for k in range(4):
            adj_quads[vs[k]].append((vs[(k + 1) & 3], vs[(k + 2) & 3], vs[(k + 3) & 3]))

    is_canon = bytearray(V)
    for i in range(V):
        if i <= mirror[i]:
            is_canon[i] = 1

    visited = bytearray(V)
    rx, ry, rz = [], [], []
    queue = deque()
    par_hits = 0
    edge_hits = 0
    root_hits = 0

    for start in range(V):
        if not is_canon[start] or visited[start]:
            continue
        visited[start] = 1
        queue.append(start)
        root_hits += 1
        p = verts[start]
        rx.append(p[0])
        ry.append(p[1])
        rz.append(p[2])
        while queue:
            u = queue.popleft()
            for a, b, c in adj_quads[u]:
                for nxt in (a, c):
                    if is_canon[nxt] and not visited[nxt]:
                        pred = None
                        for qa, qb, qc in adj_quads[nxt]:
                            if visited[qa] and visited[qb] and visited[qc]:
                                pa, pb, pc = verts[qa], verts[qb], verts[qc]
                                pred = (
                                    pa[0] + pc[0] - pb[0],
                                    pa[1] + pc[1] - pb[1],
                                    pa[2] + pc[2] - pb[2],
                                )
                                par_hits += 1
                                break
                        if pred is None:
                            pred = verts[u]
                            edge_hits += 1
                        visited[nxt] = 1
                        queue.append(nxt)
                        pn = verts[nxt]
                        rx.append(pn[0] - pred[0])
                        ry.append(pn[1] - pred[1])
                        rz.append(pn[2] - pred[2])

    assert len(rx) == sum(is_canon) == 9756
    vert_stream = encode_svarints(rx) + encode_svarints(ry) + encode_svarints(rz)

    # ------------------------------------------------------------------
    # 4. Face-UV Mapping (Primary UV per vertex + Sparse Seam Overrides)
    # ------------------------------------------------------------------
    v_to_vts: list[Counter] = [Counter() for _ in range(V)]
    for _, cs in faces:
        for vi, vti in cs:
            v_to_vts[vi][vti] += 1

    primary_vt = [0] * V
    for vi in range(V):
        # Deterministic tie-break: highest count, then smallest vt index
        primary_vt[vi] = min(v_to_vts[vi].items(), key=lambda kv: (-kv[1], kv[0]))[0]

    prim_deltas = [primary_vt[0]] + [primary_vt[i] - primary_vt[i - 1] for i in range(1, V)]
    seam_ci_deltas = []
    seam_vt_deltas = []
    prev_ci = 0
    for fi, (_, cs) in enumerate(faces):
        for k, (vi, vti) in enumerate(cs):
            if vti != primary_vt[vi]:
                ci = fi * 4 + k
                seam_ci_deltas.append(ci - prev_ci)
                seam_vt_deltas.append(vti - primary_vt[vi])
                prev_ci = ci

    fuv_stream = (
        encode_svarints(prim_deltas)
        + encode_uvarints([len(seam_ci_deltas)])
        + encode_uvarints(seam_ci_deltas)
        + encode_svarints(seam_vt_deltas)
    )

    # ------------------------------------------------------------------
    # 5. 2D UVs via Deterministic BFS UV-Quad Parallelogram Predictor
    # ------------------------------------------------------------------
    uv_adj: list[list[tuple[int, int, int]]] = [[] for _ in range(UV)]
    for _, cs in faces:
        uts = (cs[0][1], cs[1][1], cs[2][1], cs[3][1])
        for k in range(4):
            uv_adj[uts[k]].append((uts[(k + 1) & 3], uts[(k + 2) & 3], uts[(k + 3) & 3]))

    uv_visited = bytearray(UV)
    ru, rv = [], []
    uq = deque()
    uv_par = 0
    uv_edge = 0
    uv_roots = 0

    for start in range(UV):
        if uv_visited[start]:
            continue
        uv_visited[start] = 1
        uq.append(start)
        uv_roots += 1
        p = uvs[start]
        ru.append(p[0])
        rv.append(p[1])
        while uq:
            u = uq.popleft()
            for a, b, c in uv_adj[u]:
                for nxt in (a, c):
                    if not uv_visited[nxt]:
                        pred = None
                        for qa, qb, qc in uv_adj[nxt]:
                            if uv_visited[qa] and uv_visited[qb] and uv_visited[qc]:
                                pa, pb, pc = uvs[qa], uvs[qb], uvs[qc]
                                pred = (
                                    pa[0] + pc[0] - pb[0],
                                    pa[1] + pc[1] - pb[1],
                                )
                                uv_par += 1
                                break
                        if pred is None:
                            pred = uvs[u]
                            uv_edge += 1
                        uv_visited[nxt] = 1
                        uq.append(nxt)
                        pn = uvs[nxt]
                        ru.append(pn[0] - pred[0])
                        rv.append(pn[1] - pred[1])

    assert len(ru) == UV
    uv_stream = encode_svarints(ru) + encode_svarints(rv)

    # ------------------------------------------------------------------
    # 6. OBJ Group Runs + Vertex Groups + Rig Bones Metadata
    # ------------------------------------------------------------------
    unique_group_names = list(dict.fromkeys(name for name, _, _ in group_runs))
    gname_to_id = {name: i for i, name in enumerate(unique_group_names)}
    grun_ids = [gname_to_id[name] for name, _, _ in group_runs]
    grun_counts = [cnt for _, _, cnt in group_runs]
    assert sum(grun_counts) == F

    group_run_stream = (
        encode_uvarints([len(group_runs)])
        + encode_uvarints(grun_ids)
        + encode_uvarints(grun_counts)
    )

    # Vertex groups: store delta-encoded ranges per named group
    vgroup_names = list(vgroups.keys())
    vg_stream_nums = [len(vgroup_names)]
    for name in vgroup_names:
        ranges = vgroups[name]
        vg_stream_nums.append(len(ranges))
        prev_end = 0
        for a, b in ranges:
            vg_stream_nums.append(a - prev_end)
            vg_stream_nums.append(b - a)
            prev_end = b
    vgroup_stream = encode_uvarints(vg_stream_nums)

    # Rig bones: compact representation of MakeHuman default rig anchored to HM08 cubes/vertices
    rig_bones = []
    for bone_name, bdata in sorted(rig_raw.items()):
        def pack_endpoint(ep: dict):
            strat = ep["strategy"]
            if strat == "CUBE":
                return ["C", ep["cube_name"]]
            if strat == "VERTEX":
                return ["V", ep["vertex_index"]]
            if strat == "MEAN":
                return ["M", ep["vertex_indices"]]
            # fallback raw position converted from Blender Z-up meters -> HM08 Y-up decimeters
            pos = ep.get("default_position", [0, 0, 0])
            return ["P", [round(pos[0] * 10, 4), round(pos[2] * 10, 4), round(-pos[1] * 10, 4)]]

        rig_bones.append(
            [
                bone_name,
                bdata.get("parent") or "",
                pack_endpoint(bdata["head"]),
                pack_endpoint(bdata["tail"]),
            ]
        )

    # ------------------------------------------------------------------
    # Combine binary geometry+topology blob into ONE raw-deflate payload
    # ------------------------------------------------------------------
    sections = [
        ("mirror", mirror_stream),
        ("quads", quad_stream),
        ("verts", vert_stream),
        ("fuv", fuv_stream),
        ("uvs", uv_stream),
        ("groupRuns", group_run_stream),
        ("vgroups", vgroup_stream),
    ]
    payload = bytearray()
    section_sizes = []
    for _, buf in sections:
        payload.extend(buf)
        section_sizes.append(len(buf))

    raw_total = len(payload)
    deflated = raw_deflate(bytes(payload))
    b64 = base64.b64encode(deflated).decode("ascii")

    # Sanity-check round-trip inflate in Python
    check_raw = zlib.decompress(deflated, -15)
    assert check_raw == bytes(payload)

    # Wrap base64 nicely in JS
    wrapped_b64 = "\n".join(f'  "{b64[i : i + 100]}" +' for i in range(0, len(b64), 100))
    wrapped_b64 = wrapped_b64[:-2]  # strip trailing " +"

    OUT_JS.parent.mkdir(parents=True, exist_ok=True)
    js_content = f"""/**
 * Reverse-Engineered MakeHuman HM08 Base Mesh Topological Blueprint (CC0 1.0)
 *
 * Source asset: MakeHuman HM08 base.obj & MPFB2 mesh_metadata (CC0 1.0 Universal)
 * Generated by: scripts/compile_blueprint.py
 *
 * Structural properties exploited for lossless exact reconstruction:
 *  - Pure quad manifold: {F:,} quads ({13378:,} body + {F - 13378:,} helpers/joints), 0 triangles
 *  - Exact bilateral X-symmetry: {V:,} vertices reconstructed from {sum(is_canon):,} canonical
 *    (right + midline) vertices and {CF:,} canonical quads ({par_hits:,} parallelogram-predicted 3D verts)
 *  - Exact fixed-point precision: 0.0001 dm (0.01 mm) vertices, 1e-6 UVs ({uv_par:,} parallelogram-predicted UVs)
 *  - Compressed binary payload: {len(deflated):,} bytes raw-deflate ({1749303 / len(deflated):.1f}x smaller than base.obj)
 */

export const HM08_META = Object.freeze({{
  basemesh: "hm08",
  license: "CC0-1.0",
  units: "decimeters",
  vertexCount: {V},
  bodyVertexCount: 13380,
  canonicalVertexCount: {sum(is_canon)},
  quadCount: {F},
  bodyQuadCount: 13378,
  canonicalQuadCount: {CF},
  uvCount: {UV},
  bodyUvCount: 14517,
  vertexScale: 10000,
  uvScale: 1000000,
  rawPayloadBytes: {raw_total},
  compressedPayloadBytes: {len(deflated)},
  sectionByteLengths: {json.dumps(section_sizes)},
}});

export const HM08_GROUP_NAMES = Object.freeze({json.dumps(unique_group_names)});

export const HM08_VERTEX_GROUP_NAMES = Object.freeze({json.dumps(vgroup_names)});

export const HM08_CONFIG = Object.freeze({json.dumps(config, separators=(",", ":"))});

/**
 * MakeHuman default skeleton bones anchored directly to HM08 joint cubes & vertex indices.
 * Format: [boneName, parentName, [strategy, ref], [strategy, ref]]
 *   strategy "C" = joint cube centroid, "V" = vertex index, "M" = mean of vertex indices
 */
export const HM08_DEFAULT_RIG_BONES = Object.freeze({json.dumps(rig_bones, separators=(",", ":"))});

/**
 * Raw-deflated (RFC 1951) binary topology & residual blueprint encoded as Base64.
 */
export const HM08_BLUEPRINT_B64 =
{wrapped_b64};
"""

    OUT_JS.write_text(js_content, encoding="utf-8")

    print("=== COMPILED HM08 REVERSE-ENGINEERED BLUEPRINT ===")
    for name, buf in sections:
        c = len(raw_deflate(buf))
        print(f"  {name:12s}: raw={len(buf):7,d} B | deflate={c:7,d} B")
    print(f"  TOTAL RAW   : {raw_total:7,d} B")
    print(f"  TOTAL ZLIB  : {len(deflated):7,d} B ({len(deflated)/1024:.1f} KB)")
    print(f"  OUTPUT JS   : {OUT_JS.stat().st_size:7,d} B ({OUT_JS.stat().st_size/1024:.1f} KB) -> {OUT_JS}")
    print(f"  3D BFS stats: parallelogram={par_hits}, edge={edge_hits}, roots={root_hits}")
    print(f"  UV BFS stats: parallelogram={uv_par}, edge={uv_edge}, roots={uv_roots}")


if __name__ == "__main__":
    compile_blueprint()
