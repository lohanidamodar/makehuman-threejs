#!/usr/bin/env python3
"""Download MakeHuman CC0 weights.default.json, hm08-crude_kit_CC0.zip, and inspect remote CC0 asset zips."""

from __future__ import annotations

import io
import json
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data" / "makehuman-hm08"
WARDROBE_RAW = DATA_DIR / "wardrobe_raw"

WEIGHTS_URL = "https://raw.githubusercontent.com/makehumancommunity/mpfb2/master/src/mpfb/data/rigs/standard/weights.default.json"
CRUDE_KIT_URL = "https://github.com/Makehuman-2/MH2_Asset_Repository_CCO/releases/download/CC0/hm08-crude_kit_CC0.zip"
MH_SYSTEM_URL = "https://github.com/Makehuman-2/MH2_Asset_Repository_CCO/releases/download/CC0/hm08-mh_system_CC0.zip"
HAIR_PACK_URL = "https://github.com/Makehuman-2/MH2_Asset_Repository_CCO/releases/download/CC0/legacy-community_hair_pack1_CC0.zip"


class HttpRangeFile(io.RawIOBase):
    """Minimal seekable read-only file backed by HTTP Range requests (for remote zipfile inspection)."""

    def __init__(self, url: str):
        # Resolve redirect once so Range requests go straight to CDN
        req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": "human-gen/1.0"})
        with urllib.request.urlopen(req, timeout=30) as resp:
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
        with urllib.request.urlopen(req, timeout=30) as resp:
            chunk = resp.read()
        n = len(chunk)
        b[:n] = chunk
        self.pos += n
        return n


def download_file(url: str, dest: Path) -> None:
    if dest.exists() and dest.stat().st_size > 0:
        print(f"Cached: {dest.name} ({dest.stat().st_size:,} bytes)")
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": "human-gen/1.0"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        data = resp.read()
    dest.write_bytes(data)
    print(f"Downloaded: {dest.name} ({len(data):,} bytes)")


def list_remote_mhclo(label: str, url: str) -> list[str]:
    f = io.BufferedReader(HttpRangeFile(url), buffer_size=65536)
    with zipfile.ZipFile(f, "r") as zf:
        names = zf.namelist()
    mhclos = sorted(n for n in names if n.lower().endswith(".mhclo"))
    print(f"\n=== {label}: {len(names)} total files, {len(mhclos)} .mhclo assets ===")
    for m in mhclos[:60]:
        print(" ", m)
    if len(mhclos) > 60:
        print(f"  ... (+{len(mhclos) - 60} more)")
    return mhclos


def main() -> None:
    download_file(WEIGHTS_URL, DATA_DIR / "weights.default.json")
    crude_zip = WARDROBE_RAW / "hm08-crude_kit_CC0.zip"
    download_file(CRUDE_KIT_URL, crude_zip)

    with zipfile.ZipFile(crude_zip, "r") as zf:
        crude_mhclos = sorted(n for n in zf.namelist() if n.lower().endswith(".mhclo"))
        print(f"\n=== hm08-crude_kit_CC0.zip: {len(crude_mhclos)} .mhclo assets ===")
        for m in crude_mhclos:
            print(" ", m)

    sys_mhclos = list_remote_mhclo("hm08-mh_system_CC0.zip", MH_SYSTEM_URL)
    hair_mhclos = list_remote_mhclo("legacy-community_hair_pack1_CC0.zip", HAIR_PACK_URL)

    (WARDROBE_RAW / "remote_catalog.json").write_text(
        json.dumps(
            {
                "crude_kit": crude_mhclos,
                "mh_system": sys_mhclos,
                "hair_pack": hair_mhclos,
            },
            indent=2,
        ),
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
