#!/usr/bin/env python3
"""Download official MakeHuman / MPFB2 CC0 morph targets (macrodetails + curated fine sliders)."""

from __future__ import annotations

import concurrent.futures
import json
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data" / "makehuman-hm08"
TARGETS_DIR = DATA_DIR / "targets"
BASE_URL = "https://raw.githubusercontent.com/makehumancommunity/mpfb2/master/src/mpfb/data/targets"

# Curated MakeHuman fine sliders grouped into clean UI sections.
# Format: (pack_name, ui_group, category_in_target_json, slider_name, display_label, bipolar)
FINE_SLIDERS = [
    # ---- FACE & HEAD ----
    ("face", "Head Shape", "head", "head-scale-vert-decr-incr", "Head Height", True),
    ("face", "Head Shape", "head", "head-scale-horiz-decr-incr", "Head Width", True),
    ("face", "Head Shape", "head", "head-scale-depth-decr-incr", "Head Depth", True),
    ("face", "Head Shape", "head", "head-fat-decr-incr", "Face Fullness", True),
    ("face", "Head Shape", "head", "head-oval", "Oval Face", False),
    ("face", "Head Shape", "head", "head-round", "Round Face", False),
    ("face", "Head Shape", "head", "head-square", "Square Face", False),
    ("face", "Head Shape", "head", "head-diamond", "Diamond Face", False),

    ("face", "Eyes & Brows", "eyes", "eye-scale-decr-incr", "Eye Size", True),
    ("face", "Eyes & Brows", "eyes", "eye-trans-in-out", "Eye Spacing", True),
    ("face", "Eyes & Brows", "eyes", "eye-trans-down-up", "Eye Height", True),
    ("face", "Eyes & Brows", "eyes", "eye-corner2-down-up", "Outer Corner Tilt", True),
    ("face", "Eyes & Brows", "eyes", "eye-epicanthus-in-out", "Epicanthic Fold", True),
    ("face", "Eyes & Brows", "eyebrows", "eyebrows-angle-down-up", "Brow Angle", True),
    ("face", "Eyes & Brows", "eyebrows", "eyebrows-trans-down-up", "Brow Height", True),

    ("face", "Nose", "nose", "nose-scale-vert-decr-incr", "Nose Length", True),
    ("face", "Nose", "nose", "nose-scale-horiz-decr-incr", "Nose Width", True),
    ("face", "Nose", "nose", "nose-scale-depth-decr-incr", "Nose Projection", True),
    ("face", "Nose", "nose", "nose-point-down-up", "Nose Tip Tilt", True),
    ("face", "Nose", "nose", "nose-hump-decr-incr", "Bridge Hump", True),
    ("face", "Nose", "nose", "nose-flaring-decr-incr", "Nostril Flare", True),

    ("face", "Mouth & Lips", "mouth", "mouth-scale-horiz-decr-incr", "Mouth Width", True),
    ("face", "Mouth & Lips", "mouth", "mouth-upperlip-volume-decr-incr", "Upper Lip Fullness", True),
    ("face", "Mouth & Lips", "mouth", "mouth-lowerlip-volume-decr-incr", "Lower Lip Fullness", True),
    ("face", "Mouth & Lips", "mouth", "mouth-angles-down-up", "Mouth Corners (Smile)", True),
    ("face", "Mouth & Lips", "mouth", "mouth-trans-down-up", "Mouth Height", True),

    ("face", "Jaw, Cheeks & Ears", "chin", "chin-width-decr-incr", "Chin Width", True),
    ("face", "Jaw, Cheeks & Ears", "chin", "chin-prominent-decr-incr", "Chin Projection", True),
    ("face", "Jaw, Cheeks & Ears", "chin", "chin-jaw-drop-decr-incr", "Jaw Drop", True),
    ("face", "Jaw, Cheeks & Ears", "chin", "chin-cleft-decr-incr", "Chin Cleft", True),
    ("face", "Jaw, Cheeks & Ears", "cheek", "cheek-bones-decr-incr", "Cheekbones", True),
    ("face", "Jaw, Cheeks & Ears", "cheek", "cheek-volume-decr-incr", "Cheek Volume", True),
    ("face", "Jaw, Cheeks & Ears", "ears", "ear-scale-decr-incr", "Ear Size", True),
    ("face", "Jaw, Cheeks & Ears", "ears", "ear-flap-decr-incr", "Ear Flare", True),

    # ---- TORSO & CORE ----
    ("torso", "Neck & Shoulders", "neck", "measure-neck-height-decr-incr", "Neck Length", True),
    ("torso", "Neck & Shoulders", "neck", "measure-neck-circ-decr-incr", "Neck Thickness", True),
    ("torso", "Neck & Shoulders", "torso", "measure-shoulder-dist-decr-incr", "Shoulder Width", True),
    ("torso", "Neck & Shoulders", "torso", "torso-vshape-decr-incr", "Torso V-Shape", True),

    ("torso", "Chest & Back", "torso", "torso-muscle-pectoral-decr-incr", "Pectoral Muscle", True),
    ("torso", "Chest & Back", "torso", "torso-muscle-dorsi-decr-incr", "Back Lats", True),
    ("torso", "Chest & Back", "torso", "torso-scale-depth-decr-incr", "Chest Depth", True),
    ("torso", "Chest & Back", "torso", "measure-bust-circ-decr-incr", "Chest / Bust Size", True),
    ("torso", "Chest & Back", "breast", "breast-trans-down-up", "Breast Height", True),
    ("torso", "Chest & Back", "breast", "breast-dist-decr-incr", "Breast Spacing", True),
    ("torso", "Chest & Back", "breast", "breast-point-decr-incr", "Breast Firmness", True),

    ("torso", "Waist, Stomach & Hips", "torso", "measure-waist-circ-decr-incr", "Waist Size", True),
    ("torso", "Waist, Stomach & Hips", "stomach", "stomach-tone-decr-incr", "Stomach Tone", True),
    ("torso", "Waist, Stomach & Hips", "stomach", "stomach-pregnant-decr-incr", "Belly / Pregnancy", True),
    ("torso", "Waist, Stomach & Hips", "torso", "measure-hips-circ-decr-incr", "Hip Width", True),
    ("torso", "Waist, Stomach & Hips", "buttocks", "buttocks-volume-decr-incr", "Buttocks Volume", True),

    # ---- ARMS & LEGS ----
    ("limbs", "Arms & Hands", "arms", "measure-upperarm-length-decr-incr", "Upper Arm Length", True),
    ("limbs", "Arms & Hands", "arms", "measure-lowerarm-length-decr-incr", "Forearm Length", True),
    ("limbs", "Arms & Hands", "arms", "upperarm-shoulder-muscle-decr-incr", "Deltoid Muscle", True),
    ("limbs", "Arms & Hands", "arms", "upperarm-muscle-decr-incr", "Bicep / Tricep Muscle", True),
    ("limbs", "Arms & Hands", "arms", "upperarm-fat-decr-incr", "Upper Arm Fullness", True),
    ("limbs", "Arms & Hands", "arms", "lowerarm-muscle-decr-incr", "Forearm Muscle", True),
    ("limbs", "Arms & Hands", "hands", "hand-scale-decr-incr", "Hand Size", True),
    ("limbs", "Arms & Hands", "hands", "hand-fingers-length-decr-incr", "Finger Length", True),
    ("limbs", "Arms & Hands", "hands", "hand-fingers-diameter-decr-incr", "Finger Thickness", True),

    ("limbs", "Legs & Feet", "legs", "measure-upperleg-height-decr-incr", "Thigh Length", True),
    ("limbs", "Legs & Feet", "legs", "measure-lowerleg-height-decr-incr", "Shin Length", True),
    ("limbs", "Legs & Feet", "legs", "measure-thigh-circ-decr-incr", "Thigh Girth", True),
    ("limbs", "Legs & Feet", "legs", "upperleg-muscle-decr-incr", "Quad Muscle", True),
    ("limbs", "Legs & Feet", "legs", "upperleg-fat-decr-incr", "Thigh Fullness", True),
    ("limbs", "Legs & Feet", "legs", "measure-calf-circ-decr-incr", "Calf Girth", True),
    ("limbs", "Legs & Feet", "legs", "lowerleg-muscle-decr-incr", "Calf Muscle", True),
    ("limbs", "Legs & Feet", "legs", "leg-valgus-decr-incr", "Knee Alignment", True),
    ("limbs", "Legs & Feet", "feet", "foot-scale-decr-incr", "Foot Size", True),
    ("limbs", "Legs & Feet", "feet", "measure-ankle-circ-decr-incr", "Ankle Girth", True),
]


def build_download_list():
    target_catalog = json.loads((DATA_DIR / "target.json").read_text(encoding="utf-8"))
    downloads: dict[str, list[str]] = {}  # local_rel_path -> list of candidate remote paths

    # 1. All 24 race x gender x age macro targets
    for race in ("african", "asian", "caucasian"):
        for gender in ("female", "male"):
            for age in ("baby", "child", "young", "old"):
                rel = f"macrodetails/{race}-{gender}-{age}.target.gz"
                downloads[rel] = [rel]

    # 2. All 64 non-empty universal x gender x age x muscle x weight macro targets
    for gender in ("female", "male"):
        for age in ("baby", "child", "young", "old"):
            for muscle in ("minmuscle", "averagemuscle", "maxmuscle"):
                for weight in ("minweight", "averageweight", "maxweight"):
                    if muscle == "averagemuscle" and weight == "averageweight":
                        continue
                    rel = f"macrodetails/universal-{gender}-{age}-{muscle}-{weight}.target.gz"
                    downloads[rel] = [rel]

    # 3. 16 height macro targets (averagemuscle-averageweight across all gender x age)
    for gender in ("female", "male"):
        for age in ("baby", "child", "young", "old"):
            for h in ("minheight", "maxheight"):
                rel = f"macrodetails/height/{gender}-{age}-averagemuscle-averageweight-{h}.target.gz"
                downloads[rel] = [rel]

    # 4. 12 proportions macro targets (averagemuscle-averageweight across female/male x child/young/old)
    for gender in ("female", "male"):
        for age in ("child", "young", "old"):
            for p in ("idealproportions", "uncommonproportions"):
                rel = f"macrodetails/proportions/{gender}-{age}-averagemuscle-averageweight-{p}.target.gz"
                downloads[rel] = [rel]

    # 5. Curated fine sliders from target.json
    # For left/right paired targets, only download the right side (r-*) and mirror to left in compiler!
    slider_manifest = []
    for pack, ui_group, cat, slider_name, label, bipolar in FINE_SLIDERS:
        cats = target_catalog[cat]["categories"]
        entry = next((c for c in cats if c["name"] == slider_name), None)
        if not entry:
            print(f"WARNING: slider {cat}/{slider_name} not found in target.json")
            continue

        has_lr = entry.get("has_left_and_right", False)
        opp = entry.get("opposites", {})
        spec = {
            "pack": pack,
            "uiGroup": ui_group,
            "category": cat,
            "id": slider_name,
            "label": label,
            "bipolar": bipolar,
            "mirrorLR": has_lr,
            "neg": None,
            "pos": None,
        }

        def register_target(tname: str) -> str:
            rel = f"{cat}/{tname}.target.gz"
            cands = [rel]
            if tname.startswith("measure-"):
                cands.append(f"measure/{tname}.target.gz")
            downloads[rel] = cands
            return rel

        if not bipolar:
            tname = entry["targets"][0]
            spec["pos"] = register_target(tname)
        elif has_lr:
            if opp.get("negative-right"):
                spec["neg"] = register_target(opp["negative-right"])
            if opp.get("positive-right"):
                spec["pos"] = register_target(opp["positive-right"])
        else:
            if opp.get("negative-unsided"):
                spec["neg"] = register_target(opp["negative-unsided"])
            if opp.get("positive-unsided"):
                spec["pos"] = register_target(opp["positive-unsided"])

        slider_manifest.append(spec)

    return downloads, slider_manifest


def fetch_one(item: tuple[str, list[str]]) -> tuple[str, int, str]:
    rel, candidates = item
    dest = TARGETS_DIR / rel
    if dest.exists() and dest.stat().st_size > 0:
        return rel, dest.stat().st_size, "cached"

    dest.parent.mkdir(parents=True, exist_ok=True)
    last_err = ""
    for cand in candidates:
        url = f"{BASE_URL}/{cand}"
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "human-gen-fetcher/1.0"})
            with urllib.request.urlopen(req, timeout=30) as resp:
                data = resp.read()
            dest.write_bytes(data)
            return rel, len(data), "ok"
        except urllib.error.HTTPError as e:
            last_err = f"HTTP {e.code} ({url})"
        except Exception as e:
            last_err = f"{e} ({url})"
    return rel, 0, f"ERROR: {last_err}"


def main() -> None:
    downloads, slider_manifest = build_download_list()
    print(f"Downloading {len(downloads)} CC0 MakeHuman targets ({len(slider_manifest)} fine sliders + 116 macro targets)...")

    ok = 0
    cached = 0
    errors = []
    total_bytes = 0

    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as pool:
        for rel, size, status in pool.map(fetch_one, downloads.items()):
            if status == "ok":
                ok += 1
                total_bytes += size
            elif status == "cached":
                cached += 1
                total_bytes += size
            else:
                errors.append((rel, status))

    (DATA_DIR / "selected_sliders.json").write_text(
        json.dumps(slider_manifest, indent=2) + "\n", encoding="utf-8"
    )
    print(f"Done: ok={ok}, cached={cached}, errors={len(errors)}, total={total_bytes/1024/1024:.2f} MB")
    for rel, err in errors[:15]:
        print(f"  FAIL {rel}: {err}")
    if errors:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
