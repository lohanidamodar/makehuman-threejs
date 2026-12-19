#!/usr/bin/env python3
"""Compile downloaded MakeHuman CC0 .target.gz files into compact symmetry-aware binary packs (.mhtp).

Binary format (raw-deflated payload decoded by src/inflate.js):
  Header:
    - uvarint: targetCount
    - For each target:
        - uvarint: nameByteLen, followed by UTF-8 name bytes
        - byte: flags (0 = full explicit, 1 = canonical half -> mirror to L, 2 = one-sided r-* -> mirror to L)
        - uvarint: entryCount
        - uvarint[entryCount]: delta-encoded vertex indices (sorted ascending)
        - svarint[entryCount]: delta-encoded dx (in 0.001 dm = 0.1 mm integer units)
        - svarint[entryCount]: delta-encoded dy
        - svarint[entryCount]: delta-encoded dz
"""

from __future__ import annotations

import gzip
import json
import zlib
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data" / "makehuman-hm08"
TARGETS_DIR = DATA_DIR / "targets"
PACKS_DIR = ROOT / "data" / "target-packs"


def encode_uvarints(nums: list[int]) -> bytes:
    out = bytearray()
    for u in nums:
        if u < 0:
            raise ValueError(f"Negative uvarint: {u}")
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
    c = zlib.compressobj(level=9, method=zlib.DEFLATED, wbits=-15)
    return c.compress(data) + c.flush()


def load_mirror() -> list[int]:
    mirror = [0] * 19158
    with (DATA_DIR / "hm08.mirror").open("r", encoding="utf-8") as f:
        for line in f:
            a, b, _ = line.strip().split()
            mirror[int(a)] = int(b)
    return mirror


def parse_target_gz(path: Path) -> dict[int, tuple[int, int, int]]:
    entries: dict[int, tuple[int, int, int]] = {}
    with gzip.open(path, "rt", encoding="utf-8", errors="ignore") as f:
        for raw in f:
            line = raw.strip()
            if not line or line.startswith("#"):
                continue
            parts = line.split()
            if len(parts) != 4 or not parts[0].isdigit():
                continue
            vi = int(parts[0])
            if vi >= 19158:
                continue
            dx = int(round(float(parts[1]) * 1000))
            dy = int(round(float(parts[2]) * 1000))
            dz = int(round(float(parts[3]) * 1000))
            if dx != 0 or dy != 0 or dz != 0:
                entries[vi] = (dx, dy, dz)
    return entries


def is_bilaterally_symmetric(entries: dict[int, tuple[int, int, int]], mirror: list[int]) -> bool:
    for vi, (dx, dy, dz) in entries.items():
        mvi = mirror[vi]
        if mvi == vi:
            if abs(dx) > 1:
                return False
            continue
        other = entries.get(mvi)
        if other is None:
            return False
        if abs(other[0] + dx) > 1 or abs(other[1] - dy) > 1 or abs(other[2] - dz) > 1:
            return False
    return True


def pack_targets(pack_name: str, items: list[tuple[str, Path, bool]], mirror: list[int]) -> dict:
    buf = bytearray()
    buf.extend(encode_uvarints([len(items)]))

    sym_count = 0
    lr_mirror_count = 0
    raw_entries_total = 0
    stored_entries_total = 0

    for target_key, path, force_lr_mirror in items:
        entries = parse_target_gz(path)
        raw_entries_total += len(entries)

        if force_lr_mirror:
            # One-sided target (e.g. r-*): store its vertices, runtime mirrors to L side
            flags = 2
            lr_mirror_count += 1
            chosen = sorted(entries.items())
        elif is_bilaterally_symmetric(entries, mirror):
            # Full bilaterally symmetric target: store only canonical half (vi <= mirror[vi])
            flags = 1
            sym_count += 1
            chosen = sorted((vi, d) for vi, d in entries.items() if vi <= mirror[vi])
        else:
            flags = 0
            chosen = sorted(entries.items())

        stored_entries_total += len(chosen)

        name_bytes = target_key.encode("utf-8")
        buf.extend(encode_uvarints([len(name_bytes)]))
        buf.extend(name_bytes)
        buf.append(flags)
        buf.extend(encode_uvarints([len(chosen)]))

        v_deltas = []
        dx_d, dy_d, dz_d = [], [], []
        prev_v = 0
        px = py = pz = 0
        for vi, (dx, dy, dz) in chosen:
            v_deltas.append(vi - prev_v)
            dx_d.append(dx - px)
            dy_d.append(dy - py)
            dz_d.append(dz - pz)
            prev_v = vi
            px, py, pz = dx, dy, dz

        buf.extend(encode_uvarints(v_deltas))
        buf.extend(encode_svarints(dx_d))
        buf.extend(encode_svarints(dy_d))
        buf.extend(encode_svarints(dz_d))

    raw_bytes = bytes(buf)
    deflated = raw_deflate(raw_bytes)
    out_path = PACKS_DIR / f"{pack_name}.mhtp"
    out_path.write_bytes(deflated)

    print(
        f"  Pack {pack_name:6s}: {len(items):3d} targets | "
        f"entries {raw_entries_total:7,d} -> {stored_entries_total:7,d} (sym={sym_count}, lr={lr_mirror_count}) | "
        f"deflated={len(deflated):7,d} B ({len(deflated)/1024:.1f} KB)"
    )
    return {
        "file": f"{pack_name}.mhtp",
        "targetCount": len(items),
        "rawBytes": len(raw_bytes),
        "compressedBytes": len(deflated),
    }


def main() -> None:
    PACKS_DIR.mkdir(parents=True, exist_ok=True)
    mirror = load_mirror()
    sliders = json.loads((DATA_DIR / "selected_sliders.json").read_text(encoding="utf-8"))
    macro_cfg = json.loads((DATA_DIR / "macro.json").read_text(encoding="utf-8"))

    # 1. Macro pack: all 116 downloaded macro targets
    macro_items: list[tuple[str, Path, bool]] = []
    for race in ("african", "asian", "caucasian"):
        for gender in ("female", "male"):
            for age in ("baby", "child", "young", "old"):
                key = f"{race}-{gender}-{age}"
                macro_items.append((key, TARGETS_DIR / f"macrodetails/{key}.target.gz", False))

    for gender in ("female", "male"):
        for age in ("baby", "child", "young", "old"):
            for muscle in ("minmuscle", "averagemuscle", "maxmuscle"):
                for weight in ("minweight", "averageweight", "maxweight"):
                    if muscle == "averagemuscle" and weight == "averageweight":
                        continue
                    key = f"universal-{gender}-{age}-{muscle}-{weight}"
                    macro_items.append((key, TARGETS_DIR / f"macrodetails/{key}.target.gz", False))

    for gender in ("female", "male"):
        for age in ("baby", "child", "young", "old"):
            for h in ("minheight", "maxheight"):
                key = f"height/{gender}-{age}-{h}"
                src = TARGETS_DIR / f"macrodetails/height/{gender}-{age}-averagemuscle-averageweight-{h}.target.gz"
                macro_items.append((key, src, False))

    for gender in ("female", "male"):
        for age in ("child", "young", "old"):
            for p in ("idealproportions", "uncommonproportions"):
                key = f"proportions/{gender}-{age}-{p}"
                src = TARGETS_DIR / f"macrodetails/proportions/{gender}-{age}-averagemuscle-averageweight-{p}.target.gz"
                macro_items.append((key, src, False))

    # 2. Fine packs grouped by pack name (face, torso, limbs)
    fine_by_pack: dict[str, list[tuple[str, Path, bool]]] = defaultdict(list)
    seen_keys: dict[str, set[str]] = defaultdict(set)
    ui_sliders = []

    for s in sliders:
        pack = s["pack"]
        mirror_lr = bool(s["mirrorLR"])
        neg_key = None
        pos_key = None

        if s["neg"]:
            neg_key = s["neg"].replace(".target.gz", "")
            if neg_key not in seen_keys[pack]:
                seen_keys[pack].add(neg_key)
                fine_by_pack[pack].append((neg_key, TARGETS_DIR / s["neg"], mirror_lr))

        if s["pos"]:
            pos_key = s["pos"].replace(".target.gz", "")
            if pos_key not in seen_keys[pack]:
                seen_keys[pack].add(pos_key)
                fine_by_pack[pack].append((pos_key, TARGETS_DIR / s["pos"], mirror_lr))

        ui_sliders.append(
            {
                "pack": pack,
                "uiGroup": s["uiGroup"],
                "id": s["id"],
                "label": s["label"],
                "bipolar": s["bipolar"],
                "neg": neg_key,
                "pos": pos_key,
            }
        )

    print("=== COMPILING MAKEHUMAN CC0 BINARY TARGET PACKS ===")
    packs_meta = {}
    packs_meta["macro"] = pack_targets("macro", macro_items, mirror)
    for pack_name in ("face", "torso", "limbs"):
        packs_meta[pack_name] = pack_targets(pack_name, fine_by_pack[pack_name], mirror)

    manifest = {
        "basemesh": "hm08",
        "license": "CC0-1.0",
        "scale": 1000,
        "packs": packs_meta,
        "macro": macro_cfg["macrotargets"],
        "sliders": ui_sliders,
    }
    (PACKS_DIR / "manifest.json").write_text(
        json.dumps(manifest, separators=(",", ":")), encoding="utf-8"
    )
    total_kb = sum(p["compressedBytes"] for p in packs_meta.values()) / 1024
    print(f"TOTAL compressed target packs: {total_kb:.1f} KB across {len(packs_meta)} packs!")

    # Clean up temporary sample file if present
    sample = DATA_DIR / "sample_target.target.gz"
    if sample.exists():
        sample.unlink()


if __name__ == "__main__":
    main()
