#!/usr/bin/env python3
"""Compile MakeHuman CC0 rig.default.json + weights.default.json into a compact binary skinning pack."""

from __future__ import annotations

import json
import struct
import zlib
from collections import deque
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data" / "makehuman-hm08"
PACKS_DIR = ROOT / "data" / "target-packs"


def raw_deflate(data: bytes) -> bytes:
    c = zlib.compressobj(level=9, method=zlib.DEFLATED, wbits=-15)
    return c.compress(data) + c.flush()


def main() -> None:
    rig = json.loads((DATA_DIR / "rig.default.json").read_text(encoding="utf-8"))
    weights_raw = json.loads((DATA_DIR / "weights.default.json").read_text(encoding="utf-8"))["weights"]

    # 1. Topological parent-before-child ordering of all 163 bones
    children: dict[str, list[str]] = {}
    roots: list[str] = []
    for bname, bdata in sorted(rig.items()):
        parent = bdata.get("parent") or ""
        if not parent:
            roots.append(bname)
        else:
            children.setdefault(parent, []).append(bname)

    bone_order: list[str] = []
    q = deque(sorted(roots))
    while q:
        b = q.popleft()
        bone_order.append(b)
        for ch in sorted(children.get(b, [])):
            q.append(ch)

    assert len(bone_order) == len(rig) == 163
    bone_to_idx = {name: i for i, name in enumerate(bone_order)}

    # 2. Build compact bone definition list in topological order
    bones_meta = []
    for name in bone_order:
        bdata = rig[name]
        parent_name = bdata.get("parent") or ""
        parent_idx = bone_to_idx[parent_name] if parent_name else -1

        def pack_ep(ep: dict):
            s = ep["strategy"]
            if s == "CUBE":
                return ["C", ep["cube_name"]]
            if s == "VERTEX":
                return ["V", ep["vertex_index"]]
            if s == "MEAN":
                return ["M", ep["vertex_indices"]]
            p = ep.get("default_position", [0, 0, 0])
            return ["P", [round(p[0] * 10, 4), round(p[2] * 10, 4), round(-p[1] * 10, 4)]]

        bones_meta.append(
            {
                "name": name,
                "parent": parent_idx,
                "head": pack_ep(bdata["head"]),
                "tail": pack_ep(bdata["tail"]),
                "roll": round(float(bdata.get("roll", 0.0)), 6),
            }
        )

    # 3. Collect per-vertex bone influences and keep top 4 normalized to uint16 sum=65535
    V = 19158
    per_vert: list[list[tuple[float, int]]] = [[] for _ in range(V)]
    for bname, entries in weights_raw.items():
        if bname not in bone_to_idx:
            continue
        bi = bone_to_idx[bname]
        for vi, w in entries:
            if 0 <= vi < V and w > 0:
                per_vert[vi].append((float(w), bi))

    b_cols = [bytearray(V) for _ in range(4)]
    w_cols = [bytearray(V * 2) for _ in range(4)]

    max_dropped_weight = 0.0
    unweighted = 0
    for vi in range(V):
        infs = per_vert[vi]
        if not infs:
            unweighted += 1
            b_cols[0][vi] = 0
            struct.pack_into("<H", w_cols[0], vi * 2, 65535)
            continue

        infs.sort(key=lambda x: (-x[0], x[1]))
        if len(infs) > 4:
            dropped = sum(x[0] for x in infs[4:])
            if dropped > max_dropped_weight:
                max_dropped_weight = dropped
        top = infs[:4]
        total_w = sum(x[0] for x in top)
        if total_w <= 0:
            b_cols[0][vi] = 0
            struct.pack_into("<H", w_cols[0], vi * 2, 65535)
            continue

        # Quantize to uint16 summing strictly to 65535
        q_weights = [int(round((w / total_w) * 65535)) for w, _ in top]
        diff = 65535 - sum(q_weights)
        q_weights[0] = max(0, min(65535, q_weights[0] + diff))

        for slot, ((_, bi), qw) in enumerate(zip(top, q_weights)):
            b_cols[slot][vi] = bi
            struct.pack_into("<H", w_cols[slot], vi * 2, qw)

    # Pack into single raw-deflated blob: 4*V bytes (bone indices) + 4*2*V bytes (uint16 LE weights)
    raw_blob = b"".join(b_cols) + b"".join(w_cols)
    deflated = raw_deflate(raw_blob)

    PACKS_DIR.mkdir(parents=True, exist_ok=True)
    out_bin = PACKS_DIR / "rig-default.mhsk"
    out_bin.write_bytes(deflated)

    out_meta = PACKS_DIR / "rig-default.json"
    out_meta.write_text(
        json.dumps(
            {
                "name": "rig.default",
                "license": "CC0-1.0",
                "basemesh": "hm08",
                "vertexCount": V,
                "boneCount": len(bones_meta),
                "rawBytes": len(raw_blob),
                "compressedBytes": len(deflated),
                "bones": bones_meta,
            },
            separators=(",", ":"),
        ),
        encoding="utf-8",
    )

    print(
        f"Compiled rig.default: {len(bones_meta)} bones (topologically ordered), {V} verts "
        f"(unweighted={unweighted}, max_dropped_tail_weight={max_dropped_weight:.4f})"
    )
    print(f"  Binary weights: raw={len(raw_blob):,} B -> deflated={len(deflated):,} B ({len(deflated)/1024:.1f} KB)")
    print(f"  Metadata JSON : {out_meta.stat().st_size:,} B -> {out_meta}")


if __name__ == "__main__":
    main()
