#!/usr/bin/env python3
"""
Download & extract a comprehensive 100% CC0 1.0 MakeHuman / MPFB2 wardrobe & hairstyle library
into data/wardrobe/ and generate data/wardrobe/catalog.json with pre-resolved texture paths.

Sources (all verified CC0 1.0 Universal):
  1. Local data/makehuman-hm08/wardrobe_raw/hm08-crude_kit_CC0.zip
  2. GitHub Makehuman-2/MH2_Asset_Repository_CCO (release tag CC0):
       - hm08-mh_system_CC0.zip (HTTP Range selective extraction)
       - hm08-dresses_pk1_CC0.zip (HTTP Range selective extraction)
       - hm08-RP_Viking_set_CC0.zip
       - hm08-bth_football_kit_CC0.zip
       - hm08-jewelery_pack_CC0.zip
  3. Official MPFB2 CC0 Asset Packs (files.makehumancommunity.org/asset_packs/*_cc0.zip):
       - shirts01_cc0.zip, pants01_cc0.zip, skirts01_cc0.zip, suits01_cc0.zip
       - hair01_cc0.zip (HTTP Range), shoes01_cc0.zip (HTTP Range)
       - hats01_cc0.zip, glasses01_cc0.zip, gloves01_cc0.zip
"""

from __future__ import annotations

import io
import json
import re
import time
import urllib.request
import zipfile
from pathlib import Path


def urlopen_retry(req, timeout=45, retries=3):
    last_err = None
    for attempt in range(retries):
        try:
            return urllib.request.urlopen(req, timeout=timeout)
        except Exception as e:
            last_err = e
            if attempt + 1 < retries:
                time.sleep(1.5 * (attempt + 1))
    raise last_err

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "makehuman-hm08" / "wardrobe_raw"
OUT_DIR = ROOT / "data" / "wardrobe"

GH_CC0 = "https://github.com/Makehuman-2/MH2_Asset_Repository_CCO/releases/download/CC0"
MPFB_CC0 = "https://files.makehumancommunity.org/asset_packs"

# Known author prefixes in MPFB2 community asset packs to strip for clean UI names
AUTHOR_PREFIXES = [
    "aethelraed_unraed_",
    "skalldyrssuppe_",
    "culturalibre_",
    "namuhekam_",
    "grinsegold_",
    "frankyaye_",
    "marco_105_",
    "kwnet_at_",
    "mindfront_",
    "joepal_",
    "jujube_",
    "toigo_",
    "cortu_",
    "elvs_",
    "ews_",
    "bth_",
]

# Explicit curated picks from local hm08-crude_kit_CC0.zip
CRUDE_PICKS = [
    ("assets/clothes/male_crude_tshirt/", "top", "Basic T-Shirt", "#3b82f6"),
    ("assets/clothes/crude_female_tshirt/", "top", "Fitted Tee", "#ec4899"),
    ("assets/clothes/male_crude_labcoat/", "top", "Lab Coat", "#f1f5f9"),
    ("assets/clothes/crude_lab_coat_open_female/", "top", "Lab Coat (Fitted)", "#f8fafc"),
    ("assets/clothes/crude_bra/", "top", "Sports Top", "#e11d48"),
    ("assets/clothes/crude_loose_pants/", "bottom", "Relaxed Pants", "#334155"),
    ("assets/clothes/crude_leggings/", "bottom", "Leggings", "#1e293b"),
    ("assets/clothes/crude_female_underwear/", "bottom", "Athletic Briefs", "#475569"),
    ("assets/clothes/crude_gown/", "dress", "Evening Gown", "#7c3aed"),
    ("assets/clothes/crude_swimsuit/", "outfit", "One-Piece Swimsuit", "#0284c7"),
    ("assets/clothes/crude_high_socks/", "socks", "Knee-High Socks", "#f1f5f9"),
    ("assets/clothes/crude_low_socks/", "socks", "Ankle Socks", "#e2e8f0"),
    ("assets/clothes/crude_hat/", "hat", "Casual Cap", "#475569"),
    ("assets/clothes/crude_gloves/", "gloves", "Classic Gloves", "#334155"),
    ("assets/clothes/crude_long_gloves/", "gloves", "Opera Gloves", "#1e293b"),
    ("assets/clothes/crude_lab_glasses/", "glasses", "Lab Glasses", "#cbd5e1"),
]

# Curated picks from hm08-mh_system_CC0.zip (all major system hair, suits, shoes, hats, brows)
SYSTEM_PICKS = [
    # Hair (all 10 system styles)
    ("assets/hair/short01/", "hair", "Short Classic", "#ffffff"),
    ("assets/hair/short02/", "hair", "Short Swept", "#ffffff"),
    ("assets/hair/short03/", "hair", "Short Side-Part", "#ffffff"),
    ("assets/hair/short04/", "hair", "Short Textured", "#ffffff"),
    ("assets/hair/bob01/", "hair", "Classic Bob", "#ffffff"),
    ("assets/hair/bob02/", "hair", "Layered Bob", "#ffffff"),
    ("assets/hair/long01/", "hair", "Long Flowing", "#ffffff"),
    ("assets/hair/ponytail01/", "hair", "Ponytail", "#ffffff"),
    ("assets/hair/braid01/", "hair", "Braid", "#ffffff"),
    ("assets/hair/afro01/", "hair", "Afro", "#ffffff"),
    # Outfits (all 12 system outfits!)
    ("assets/clothes/male_casualsuit01/", "outfit", "Casual Suit 1 (Shirt & Jeans)", "#ffffff"),
    ("assets/clothes/male_casualsuit02/", "outfit", "Casual Suit 2 (Tee & Jeans)", "#ffffff"),
    ("assets/clothes/male_casualsuit03/", "outfit", "Casual Suit 3 (Jacket)", "#ffffff"),
    ("assets/clothes/male_casualsuit04/", "outfit", "Casual Suit 4 (Pullover)", "#ffffff"),
    ("assets/clothes/male_casualsuit05/", "outfit", "Casual Suit 5 (Polo)", "#ffffff"),
    ("assets/clothes/male_casualsuit06/", "outfit", "Casual Suit 6 (Sweater)", "#ffffff"),
    ("assets/clothes/male_elegantsuit01/", "outfit", "Formal Business Suit", "#ffffff"),
    ("assets/clothes/male_worksuit01/", "outfit", "Work Jacket & Jeans", "#ffffff"),
    ("assets/clothes/female_casualsuit01/", "outfit", "Casual Top & Jeans", "#ffffff"),
    ("assets/clothes/female_casualsuit02/", "outfit", "Casual Jacket & Jeans", "#ffffff"),
    ("assets/clothes/female_sportsuit01/", "outfit", "Sportswear", "#ffffff"),
    ("assets/clothes/female_elegantsuit01/", "dress", "Elegant Dress", "#ffffff"),
    # Shoes (all 6 system footwear)
    ("assets/clothes/shoes01/", "shoes", "Classic Oxfords", "#ffffff"),
    ("assets/clothes/shoes02/", "shoes", "Sneakers", "#ffffff"),
    ("assets/clothes/shoes03/", "shoes", "Formal Shoes", "#ffffff"),
    ("assets/clothes/shoes04/", "shoes", "Ankle Boots", "#ffffff"),
    ("assets/clothes/shoes05/", "shoes", "Combat Boots", "#ffffff"),
    ("assets/clothes/shoes06/", "shoes", "Athletic Runners", "#ffffff"),
    # Hats
    ("assets/clothes/fedora01/", "hat", "Fedora Hat", "#ffffff"),
    ("assets/clothes/fedora_cocked/", "hat", "Tilted Fedora", "#ffffff"),
    # Eyebrows (curated 6 distinct shapes)
    ("assets/eyebrows/eyebrow001/", "eyebrows", "Natural Brows", "#ffffff"),
    ("assets/eyebrows/eyebrow002/", "eyebrows", "Arched Brows", "#ffffff"),
    ("assets/eyebrows/eyebrow004/", "eyebrows", "Soft Brows", "#ffffff"),
    ("assets/eyebrows/eyebrow006/", "eyebrows", "Defined Brows", "#ffffff"),
    ("assets/eyebrows/eyebrow007/", "eyebrows", "Full Brows", "#ffffff"),
    ("assets/eyebrows/eyebrow010/", "eyebrows", "Thick Brows", "#ffffff"),
    # High-poly eyes (kept in catalog for compatibility)
    ("assets/eyes/high-poly/", "eyes", "Realistic Eyes (High-Poly)", "#ffffff"),
]

# Explicit picks from smaller GitHub CC0 packs
VIKING_PICKS = [
    ("assets/hair/scalp_viking/", "hair", "Viking Hair", "#ffffff"),
    ("assets/clothes/beard_viking/", "facial_hair", "Viking Beard", "#ffffff"),
    ("assets/clothes/moustache_viking/", "facial_hair", "Viking Moustache", "#ffffff"),
    ("assets/eyebrows/eyebrows_vkg/", "eyebrows", "Viking Brows", "#ffffff"),
    ("assets/clothes/tunic_viking/", "top", "Viking Tunic", "#ffffff"),
    ("assets/clothes/pants_viking/", "bottom", "Viking Pants", "#ffffff"),
    ("assets/clothes/boots_viking/", "shoes", "Viking Boots", "#ffffff"),
]

FOOTBALL_PICKS = [
    ("assets/clothes/bth_uga_football_player_top/", "top", "Football Jersey (Red)", "#ffffff"),
    ("assets/clothes/bth_mercer_football_player_top/", "top", "Football Jersey (Orange)", "#ffffff"),
    ("assets/clothes/bth_shirtwhite/", "top", "Athletic Undershirt", "#ffffff"),
    ("assets/clothes/bth_football_player_pants/", "bottom", "Football Pants", "#ffffff"),
    ("assets/clothes/bth_football_player_socks/", "socks", "Athletic Tube Socks", "#ffffff"),
]

JEWELRY_PICKS = [
    ("assets/clothes/pearl_necklace/", "jewelry", "Pearl Necklace", "#ffffff"),
    ("assets/clothes/pearl_earrings/", "jewelry", "Pearl Earrings", "#ffffff"),
    ("assets/clothes/diamond_earring_left_01/", "jewelry", "Diamond Stud (L)", "#ffffff"),
    ("assets/clothes/diamond_earring_right_01/", "jewelry", "Diamond Stud (R)", "#ffffff"),
    ("assets/clothes/diamond_ring_01/", "jewelry", "Diamond Ring", "#ffffff"),
    ("assets/clothes/wristbands/", "jewelry", "Wristbands", "#ffffff"),
    ("assets/clothes/wristwatch/", "jewelry", "Wristwatch", "#ffffff"),
]

# Auto-discover packs: (cache_name, url, use_range, default_slot, skip_substrings)
AUTO_PACKS = [
    ("shirts01_cc0.zip", f"{MPFB_CC0}/shirts01/shirts01_cc0.zip", False, "top", ["crude_t-shirt"]),
    ("pants01_cc0.zip", f"{MPFB_CC0}/pants01/pants01_cc0.zip", False, "bottom", []),
    ("skirts01_cc0.zip", f"{MPFB_CC0}/skirts01/skirts01_cc0.zip", False, "bottom", []),
    ("suits01_cc0.zip", f"{MPFB_CC0}/suits01/suits01_cc0.zip", True, "outfit", []),
    ("hm08-dresses_pk1_CC0.zip", f"{GH_CC0}/hm08-dresses_pk1_CC0.zip", True, "dress", []),
    ("hair01_cc0.zip", f"{MPFB_CC0}/hair01/hair01_cc0.zip", True, "hair", []),
    ("shoes01_cc0.zip", f"{MPFB_CC0}/shoes01/shoes01_cc0.zip", True, "shoes", []),
    ("hats01_cc0.zip", f"{MPFB_CC0}/hats01/hats01_cc0.zip", False, "hat", ["bag_on_head"]),
    ("glasses01_cc0.zip", f"{MPFB_CC0}/glasses01/glasses01_cc0.zip", False, "glasses", []),
    ("gloves01_cc0.zip", f"{MPFB_CC0}/gloves01/gloves01_cc0.zip", False, "gloves", []),
]


class HttpRangeFile(io.RawIOBase):
    def __init__(self, url: str):
        req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": "human-gen/1.0"})
        with urlopen_retry(req, timeout=30) as resp:
            self.url = resp.geturl()
            self.size = int(resp.headers["Content-Length"])
        self.pos = 0

    def readable(self) -> bool:
        return True

    def seekable(self) -> bool:
        return True

    def seek(self, offset: int, whence: int = io.SEEK_SET) -> int:
        if whence == io.SEEK_SET:
            self.pos = offset
        elif whence == io.SEEK_CUR:
            self.pos += offset
        elif whence == io.SEEK_END:
            self.pos = self.size + offset
        return self.pos

    def tell(self) -> int:
        return self.pos

    def readinto(self, b: bytearray) -> int:
        if self.pos >= self.size:
            return 0
        end = min(self.pos + len(b) - 1, self.size - 1)
        req = urllib.request.Request(
            self.url,
            headers={"User-Agent": "human-gen/1.0", "Range": f"bytes={self.pos}-{end}"},
        )
        with urlopen_retry(req, timeout=45) as resp:
            chunk = resp.read()
        n = len(chunk)
        b[:n] = chunk
        self.pos += n
        return n


def download_cached(url: str, dest: Path) -> Path:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() and dest.stat().st_size > 1024:
        return dest
    print(f"  Downloading {dest.name}...", flush=True)
    req = urllib.request.Request(url, headers={"User-Agent": "human-gen/1.0"})
    with urlopen_retry(req, timeout=120) as resp:
        data = resp.read()
    dest.write_bytes(data)
    print(f"  Cached {dest.name} ({len(data)/1024/1024:.1f} MB)", flush=True)
    return dest


def humanize_name(folder_name: str) -> str:
    s = folder_name.strip().lower()
    for pref in AUTHOR_PREFIXES:
        if s.startswith(pref):
            s = s[len(pref) :]
            break
    # Clean underscores/hyphens and common typos
    s = s.replace("_", " ").replace("-", " ")
    s = re.sub(r"\b0+(\d+)\b", r"\1", s)
    s = re.sub(r"\s+", " ", s).strip()
    words = []
    for w in s.split(" "):
        if w in ("3d", "uga", "mj", "mh", "f", "m", "l", "r"):
            words.append(w.upper())
        elif w == "sequind":
            words.append("Sequined")
        elif w == "bodikon":
            words.append("Bodycon")
        elif w == "tbar":
            words.append("T-Bar")
        elif w == "peeptoe":
            words.append("Peep-Toe")
        elif w == "xmas":
            words.append("Santa")
        elif w == "blackdress":
            words.append("Black Dress")
        elif w == "kneelength":
            words.append("Knee-Length")
        else:
            words.append(w.capitalize())
    return " ".join(words) or folder_name


def parse_mhclo_refs(mhclo_text: str) -> tuple[str | None, str | None, int]:
    obj_ref = None
    mat_ref = None
    vert_count = 0
    in_verts = False
    for raw in mhclo_text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if line == "verts" or line.startswith("verts "):
            in_verts = True
            continue
        if line == "delete_verts" or line.startswith("delete_verts "):
            in_verts = False
            continue
        if in_verts:
            p = line.split()
            if len(p) >= 9 or (len(p) == 1 and p[0].isdigit()):
                vert_count += 1
        else:
            p = line.split()
            if len(p) >= 2:
                if p[0] == "obj_file":
                    obj_ref = " ".join(p[1:]).strip()
                elif p[0] == "material":
                    mat_ref = " ".join(p[1:]).strip()
    return obj_ref, mat_ref, vert_count


def parse_mhmat_textures(mhmat_text: str) -> dict[str, str | None]:
    out = {"diffuse": None, "normal": None, "ao": None}
    for raw in mhmat_text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        p = line.split()
        if len(p) < 2:
            continue
        val = " ".join(p[1:]).replace("\\", "/").strip()
        if p[0] == "diffuseTexture":
            out["diffuse"] = val
        elif p[0] == "normalmapTexture":
            out["normal"] = val
        elif p[0] == "aomapTexture":
            out["ao"] = val
    return out


def match_member(candidates: list[str], prefix: str, ref: str | None) -> str | None:
    if not ref:
        return None
    ref_clean = ref.replace("\\", "/").lstrip("./")
    ref_low = ref_clean.lower()
    ref_base = Path(ref_clean).name.lower()

    # 1. Exact relative match under prefix
    for m in candidates:
        rel = m[len(prefix) :].replace("\\", "/")
        if rel.lower() == ref_low:
            return m
    # 2. Match by basename anywhere under prefix (handles materials/ subfolders & case diffs)
    for m in candidates:
        if Path(m).name.lower() == ref_base:
            return m
    return None


def extract_single_asset(
    zf: zipfile.ZipFile,
    all_names: list[str],
    prefix: str,
    slot: str,
    label: str,
    default_color: str,
    seen_ids: set[str],
) -> tuple[dict | None, int]:
    matched = [n for n in all_names if n.startswith(prefix) and not n.endswith("/")]
    if not matched:
        print(f"  WARNING: no files matched {prefix}", flush=True)
        return None, 0

    asset_id = prefix.strip("/").split("/")[-1]
    full_id = f"{slot}:{asset_id}"
    if full_id in seen_ids:
        return None, 0

    # Find primary .mhclo (prefer one directly under prefix)
    mhclos = [m for m in matched if m.lower().endswith(".mhclo")]
    if not mhclos:
        return None, 0
    mhclos.sort(key=lambda x: (x[len(prefix) :].count("/"), len(x)))
    mhclo_member = mhclos[0]

    dest_base = OUT_DIR / slot / asset_id
    dest_base.mkdir(parents=True, exist_ok=True)
    bytes_written = 0

    def ensure_member(member: str) -> Path:
        nonlocal bytes_written
        rel = member[len(prefix) :].replace("\\", "/")
        dest = dest_base / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        if not dest.exists():
            data = zf.read(member)
            dest.write_bytes(data)
            bytes_written += len(data)
        return dest

    mhclo_path = ensure_member(mhclo_member)
    mhclo_text = mhclo_path.read_text(encoding="utf-8", errors="ignore")
    obj_ref, mat_ref, vert_count = parse_mhclo_refs(mhclo_text)
    if vert_count < 8:
        print(f"  SKIP {full_id}: invalid/empty mhclo ({vert_count} verts)", flush=True)
        return None, bytes_written

    # Resolve .obj
    obj_member = match_member(matched, prefix, obj_ref)
    if not obj_member:
        objs = [m for m in matched if m.lower().endswith(".obj")]
        objs.sort(key=lambda x: (x[len(prefix) :].count("/"), len(x)))
        obj_member = objs[0] if objs else None
    if not obj_member:
        print(f"  SKIP {full_id}: no .obj found", flush=True)
        return None, bytes_written
    ensure_member(obj_member)

    # Resolve primary .mhmat
    mat_member = match_member(matched, prefix, mat_ref)
    if not mat_member:
        mats = [m for m in matched if m.lower().endswith(".mhmat")]
        mats.sort(key=lambda x: (x[len(prefix) :].count("/"), len(x)))
        mat_member = mats[0] if mats else None

    resolved_diff = None
    resolved_norm = None
    resolved_ao = None
    extracted_textures: list[str] = []

    def web_rel(member: str) -> str:
        return f"{slot}/{asset_id}/{member[len(prefix):]}".replace("\\", "/")

    if mat_member:
        mat_path = ensure_member(mat_member)
        mat_text = mat_path.read_text(encoding="utf-8", errors="ignore")
        tex_refs = parse_mhmat_textures(mat_text)

        diff_m = match_member(matched, prefix, tex_refs["diffuse"])
        norm_m = match_member(matched, prefix, tex_refs["normal"])
        ao_m = match_member(matched, prefix, tex_refs["ao"])

        for key, m in [("diffuse", diff_m), ("normal", norm_m), ("ao", ao_m)]:
            if m:
                ensure_member(m)
                wr = web_rel(m)
                extracted_textures.append(wr)
                if key == "diffuse":
                    resolved_diff = wr
                elif key == "normal":
                    resolved_norm = wr
                elif key == "ao":
                    resolved_ao = wr

    # Fallback: if no diffuse texture was resolved via mhmat, check for a root diffuse png/jpg
    if not resolved_diff:
        imgs = [
            m
            for m in matched
            if m.lower().endswith((".png", ".jpg", ".jpeg"))
            and "thumb" not in m.lower()
            and "normal" not in Path(m).name.lower()
            and "_ao" not in Path(m).name.lower()
            and "bump" not in Path(m).name.lower()
        ]
        # Prefer root-level image over materials/ variants
        imgs.sort(key=lambda x: (x[len(prefix) :].count("/"), len(x)))
        if imgs and (mat_member is None or "diffuse" in Path(imgs[0]).name.lower()):
            ensure_member(imgs[0])
            resolved_diff = web_rel(imgs[0])
            extracted_textures.append(resolved_diff)

    seen_ids.add(full_id)
    entry = {
        "id": full_id,
        "slot": slot,
        "name": label,
        "mhclo": web_rel(mhclo_member),
        "obj": web_rel(obj_member),
        "mhmat": web_rel(mat_member) if mat_member else None,
        "textures": sorted(set(extracted_textures)),
        "resolvedDiffuse": resolved_diff,
        "resolvedNormal": resolved_norm,
        "resolvedAo": resolved_ao,
        "defaultColor": default_color,
    }
    return entry, bytes_written


def extract_explicit_list(
    zf: zipfile.ZipFile,
    picks: list[tuple[str, str, str, str]],
    manifest_items: list[dict],
    seen_ids: set[str],
) -> int:
    all_names = zf.namelist()
    total = 0
    for prefix, slot, label, color in picks:
        entry, bw = extract_single_asset(zf, all_names, prefix, slot, label, color, seen_ids)
        total += bw
        if entry:
            manifest_items.append(entry)
            print(
                f"  + [{slot:11s}] {label:32s} tex={int(bool(entry['resolvedDiffuse']))}D/{int(bool(entry['resolvedNormal']))}N/{int(bool(entry['resolvedAo']))}A",
                flush=True,
            )
    return total


def extract_auto_pack(
    zf: zipfile.ZipFile,
    default_slot: str,
    skip_substrings: list[str],
    manifest_items: list[dict],
    seen_ids: set[str],
) -> int:
    all_names = zf.namelist()
    mhclo_files = sorted([n for n in all_names if n.lower().endswith(".mhclo")])
    # Group by immediate parent directory
    prefixes = []
    seen_pref = set()
    for m in mhclo_files:
        pref = m.rsplit("/", 1)[0] + "/" if "/" in m else ""
        if pref and pref not in seen_pref:
            seen_pref.add(pref)
            prefixes.append(pref)

    total = 0
    for pref in prefixes:
        low = pref.lower()
        if any(sk in low for sk in skip_substrings):
            continue
        folder = pref.strip("/").split("/")[-1]
        label = humanize_name(folder)
        entry, bw = extract_single_asset(zf, all_names, pref, default_slot, label, "#ffffff", seen_ids)
        total += bw
        if entry:
            manifest_items.append(entry)
            print(
                f"  + [{default_slot:11s}] {label:32s} tex={int(bool(entry['resolvedDiffuse']))}D/{int(bool(entry['resolvedNormal']))}N/{int(bool(entry['resolvedAo']))}A",
                flush=True,
            )
    return total


def open_pack(cache_name: str, url: str, use_range: bool) -> zipfile.ZipFile:
    cached = RAW_DIR / cache_name
    if cached.exists() and cached.stat().st_size > 1024:
        return zipfile.ZipFile(cached, "r")
    if use_range:
        rf = io.BufferedReader(HttpRangeFile(url), buffer_size=131072)
        return zipfile.ZipFile(rf, "r")
    path = download_cached(url, cached)
    return zipfile.ZipFile(path, "r")


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    manifest_items: list[dict] = []
    seen_ids: set[str] = set()
    total_new_bytes = 0

    # 1. Local crude kit
    print("=== 1. Local hm08-crude_kit_CC0.zip ===", flush=True)
    with zipfile.ZipFile(RAW_DIR / "hm08-crude_kit_CC0.zip", "r") as zf:
        total_new_bytes += extract_explicit_list(zf, CRUDE_PICKS, manifest_items, seen_ids)

    # 2. MakeHuman System Pack (HTTP Range)
    print("\n=== 2. hm08-mh_system_CC0.zip (HTTP Range) ===", flush=True)
    with open_pack("hm08-mh_system_CC0.zip", f"{GH_CC0}/hm08-mh_system_CC0.zip", True) as zf:
        total_new_bytes += extract_explicit_list(zf, SYSTEM_PICKS, manifest_items, seen_ids)

    # 3. Smaller curated GitHub CC0 packs
    for name, picks in [
        ("hm08-RP_Viking_set_CC0.zip", VIKING_PICKS),
        ("hm08-bth_football_kit_CC0.zip", FOOTBALL_PICKS),
        ("hm08-jewelery_pack_CC0.zip", JEWELRY_PICKS),
    ]:
        print(f"\n=== GitHub CC0: {name} ===", flush=True)
        with open_pack(name, f"{GH_CC0}/{name}", False) as zf:
            total_new_bytes += extract_explicit_list(zf, picks, manifest_items, seen_ids)

    # 4. Official MPFB2 & GitHub CC0 Category Packs
    for cache_name, url, use_range, slot, skips in AUTO_PACKS:
        print(f"\n=== Pack [{slot}]: {cache_name} ({'Range' if use_range else 'Download'}) ===", flush=True)
        try:
            with open_pack(cache_name, url, use_range) as zf:
                total_new_bytes += extract_auto_pack(zf, slot, skips, manifest_items, seen_ids)
        except Exception as e:
            print(f"  ERROR extracting {cache_name}: {e}", flush=True)

    # Sort items nicely within catalog: preserve curated order first, then alphabetical per slot
    catalog_path = OUT_DIR / "catalog.json"
    catalog = {
        "license": "CC0-1.0",
        "basemesh": "hm08",
        "totalItems": len(manifest_items),
        "items": manifest_items,
    }
    catalog_path.write_text(json.dumps(catalog, indent=2) + "\n", encoding="utf-8")

    # Print slot summary
    counts: dict[str, int] = {}
    for it in manifest_items:
        counts[it["slot"]] = counts.get(it["slot"], 0) + 1
    print("\n=== EXPANDED CC0 WARDROBE SUMMARY ===", flush=True)
    for slot, cnt in sorted(counts.items()):
        print(f"  {slot:12s}: {cnt}", flush=True)
    print(f"TOTAL CC0 ASSETS: {len(manifest_items)} (+{total_new_bytes/1024/1024:.2f} MB newly written)", flush=True)


if __name__ == "__main__":
    main()
