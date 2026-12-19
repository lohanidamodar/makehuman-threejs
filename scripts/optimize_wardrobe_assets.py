#!/usr/bin/env python3
"""
Optimize data/wardrobe/ for fast open-source & Appwrite Sites web hosting:
  1. Removes unreferenced files (unused alternate material textures, .mhw, filtered folders)
     and empty directories inside data/wardrobe/.
  2. Converts all referenced .png/.jpg textures to crisp WebP (max 1024x1024 preserving aspect
     ratio and full RGBA alpha for hair/brows/lace/cut-outs; q=85 diffuse/AO, q=92 normal maps).
  3. Updates data/wardrobe/catalog.json with exact .webp texture paths and verifies every file.
"""

from __future__ import annotations

import json
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
WARDROBE_DIR = ROOT / "data" / "wardrobe"
CATALOG_PATH = WARDROBE_DIR / "catalog.json"

MAX_TEX_DIM = 1024


def optimize_texture(rel_path: str, kind: str) -> tuple[str, int, int]:
    """Convert a wardrobe texture to crisp WebP (<=1024px) and return (new_rel, old_bytes, new_bytes)."""
    src = WARDROBE_DIR / rel_path
    if not src.exists():
        raise FileNotFoundError(f"Missing texture: {src}")

    old_size = src.stat().st_size
    if src.suffix.lower() == ".webp":
        return rel_path, old_size, old_size

    dest = src.with_suffix(".webp")
    new_rel = dest.relative_to(WARDROBE_DIR).as_posix()

    with Image.open(src) as im:
        has_alpha = im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info)
        if kind == "normal":
            im = im.convert("RGB")
        elif has_alpha:
            im = im.convert("RGBA")
        else:
            im = im.convert("RGB")

        w, h = im.size
        if max(w, h) > MAX_TEX_DIM:
            scale = MAX_TEX_DIM / float(max(w, h))
            nw = max(1, int(round(w * scale)))
            nh = max(1, int(round(h * scale)))
            im = im.resize((nw, nh), Image.Resampling.LANCZOS)

        quality = 92 if kind == "normal" else (88 if has_alpha else 85)
        im.save(dest, format="WEBP", quality=quality, method=5)

    new_size = dest.stat().st_size
    src.unlink()
    return new_rel, old_size, new_size


def main() -> None:
    catalog = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    items = catalog["items"]

    # 1. Track all referenced files before optimization
    used_before: set[str] = {"catalog.json"}
    for it in items:
        for k in ("mhclo", "obj", "mhmat", "resolvedDiffuse", "resolvedNormal", "resolvedAo"):
            if it.get(k):
                used_before.add(it[k])

    # 2. Prune all unreferenced files in data/wardrobe/
    pruned_count = 0
    pruned_bytes = 0
    for p in list(WARDROBE_DIR.rglob("*")):
        if not p.is_file():
            continue
        rel = p.relative_to(WARDROBE_DIR).as_posix()
        if rel not in used_before:
            pruned_bytes += p.stat().st_size
            p.unlink()
            pruned_count += 1

    # Remove empty directories bottom-up
    for d in sorted(WARDROBE_DIR.rglob("*"), key=lambda x: len(x.parts), reverse=True):
        if d.is_dir():
            try:
                d.rmdir()
            except OSError:
                pass

    print(f"Pruned {pruned_count} unreferenced files ({pruned_bytes/1048576:.2f} MB)", flush=True)

    # 3. Convert every referenced texture to WebP (dedup cache if two items share a path)
    converted_cache: dict[str, str] = {}
    tex_old_total = 0
    tex_new_total = 0
    tex_count = 0

    for it in items:
        new_tex_list = []
        for field, kind in [
            ("resolvedDiffuse", "diffuse"),
            ("resolvedNormal", "normal"),
            ("resolvedAo", "ao"),
        ]:
            rel = it.get(field)
            if not rel:
                continue
            if rel in converted_cache:
                new_rel = converted_cache[rel]
            else:
                new_rel, old_b, new_b = optimize_texture(rel, kind)
                converted_cache[rel] = new_rel
                tex_old_total += old_b
                tex_new_total += new_b
                tex_count += 1
            it[field] = new_rel
            new_tex_list.append(new_rel)
        it["textures"] = sorted(set(new_tex_list))

    CATALOG_PATH.write_text(json.dumps(catalog, indent=2) + "\n", encoding="utf-8")

    # 4. Report final wardrobe footprint
    final_files = [p for p in WARDROBE_DIR.rglob("*") if p.is_file()]
    final_mb = sum(p.stat().st_size for p in final_files) / 1048576
    print(
        f"Optimized {tex_count} textures: {tex_old_total/1048576:.2f} MB -> {tex_new_total/1048576:.2f} MB "
        f"({(1 - tex_new_total / max(1, tex_old_total))*100:.1f}% smaller!)",
        flush=True,
    )
    print(f"Final data/wardrobe/ size: {len(final_files)} files, {final_mb:.2f} MB", flush=True)


if __name__ == "__main__":
    main()
