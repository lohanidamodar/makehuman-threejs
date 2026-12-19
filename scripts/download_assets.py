#!/usr/bin/env python3
"""Download MakeHuman HM08 CC0-licensed base mesh and mesh metadata data points."""

from __future__ import annotations

import gzip
import hashlib
import json
import os
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "data" / "makehuman-hm08"

ASSETS = [
    (
        "LICENSE.ASSETS.md",
        "https://raw.githubusercontent.com/makehumancommunity/mpfb2/master/LICENSE.ASSETS.md",
    ),
    (
        "base.obj",
        "https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/3dobjs/base.obj",
    ),
    (
        "base.mhclo",
        "https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/3dobjs/base.mhclo",
    ),
    (
        "hm08_config.json",
        "https://raw.githubusercontent.com/makehumancommunity/mpfb2/master/src/mpfb/data/mesh_metadata/hm08_config.json",
    ),
    (
        "basemesh_vertex_groups.json",
        "https://raw.githubusercontent.com/makehumancommunity/mpfb2/master/src/mpfb/data/mesh_metadata/basemesh_vertex_groups.json",
    ),
    (
        "hm08.mirror",
        "https://raw.githubusercontent.com/makehumancommunity/mpfb2/master/src/mpfb/data/mesh_metadata/hm08.mirror",
    ),
    (
        "basemesh_face_to_vertex_table.json.gz",
        "https://raw.githubusercontent.com/makehumancommunity/mpfb2/master/src/mpfb/data/mesh_metadata/basemesh_face_to_vertex_table.json.gz",
    ),
    (
        "basemesh_vertex_to_face_table.json.gz",
        "https://raw.githubusercontent.com/makehumancommunity/mpfb2/master/src/mpfb/data/mesh_metadata/basemesh_vertex_to_face_table.json.gz",
    ),
    (
        "rig.default.json",
        "https://raw.githubusercontent.com/makehumancommunity/mpfb2/master/src/mpfb/data/rigs/standard/rig.default.json",
    ),
]


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    manifest = {"license": "CC0-1.0", "basemesh": "hm08", "files": {}}

    for filename, url in ASSETS:
        dest = OUT_DIR / filename
        req = urllib.request.Request(url, headers={"User-Agent": "human-gen-fetcher/1.0"})
        with urllib.request.urlopen(req, timeout=30) as resp:
            data = resp.read()
        dest.write_bytes(data)
        sha256 = hashlib.sha256(data).hexdigest()
        manifest["files"][filename] = {
            "url": url,
            "bytes": len(data),
            "sha256": sha256,
        }
        print(f"Downloaded {filename} ({len(data):,} bytes, sha256={sha256[:12]}...)")

        if filename.endswith(".json.gz"):
            unpacked_name = filename[:-3]
            unpacked_data = gzip.decompress(data)
            (OUT_DIR / unpacked_name).write_bytes(unpacked_data)
            print(f"  Decompressed -> {unpacked_name} ({len(unpacked_data):,} bytes)")

    (OUT_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"Saved manifest to {OUT_DIR / 'manifest.json'}")


if __name__ == "__main__":
    main()
