#!/usr/bin/env python3
"""Generate WebP thumbnails for every card in CARD_IMAGE_IMPORTS."""

from __future__ import annotations

import os
import re
import sys
import tempfile
from pathlib import Path

from PIL import Image

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent
UI_SRC = REPO_ROOT / "aeons-end-ui" / "src"
IMPORTS_FILE = UI_SRC / "generated-image-imports.ts"
THUMBS_DIR = UI_SRC / "card-thumbs"

MAX_WIDTH = 288
QUALITY = 84


def parse_card_imports() -> list[tuple[str, Path]]:
    source = IMPORTS_FILE.read_text(encoding="utf-8")
    imports: dict[str, str] = {}
    for match in re.finditer(
        r"""import\s+(\w+)\s+from\s+(["'])(.+?)\2""", source
    ):
        imports[match.group(1)] = match.group(3)

    block = re.search(
        r"export\s+const\s+CARD_IMAGE_IMPORTS[^=]*=\s*\{(.*?)\}", source, re.S
    )
    if not block:
        raise RuntimeError("CARD_IMAGE_IMPORTS not found")

    entries: list[tuple[str, Path]] = []
    for match in re.finditer(r"(\w+)\s*:\s*(\w+)", block.group(1)):
        card_id, identifier = match.group(1), match.group(2)
        rel = imports.get(identifier)
        if rel is None:
            raise RuntimeError(f"Missing import for {identifier} ({card_id})")
        entries.append((card_id, (UI_SRC / rel).resolve()))
    if not entries:
        raise RuntimeError("No card image entries found")
    return entries


def has_alpha(image: Image.Image) -> bool:
    if image.mode in ("RGBA", "LA", "PA"):
        return True
    if image.mode == "P" and "transparency" in image.info:
        return True
    return False


def target_size(width: int, height: int) -> tuple[int, int]:
    if width <= MAX_WIDTH:
        return width, height
    new_height = max(1, round(height * MAX_WIDTH / width))
    return MAX_WIDTH, new_height


def encode_thumb(source_path: Path, dest_path: Path) -> None:
    with Image.open(source_path) as image:
        image.load()
        src_width, src_height = image.size
        needs_alpha = has_alpha(image)
        target_width, target_height = target_size(src_width, src_height)

        if needs_alpha:
            work = image.convert("RGBA")
        else:
            work = image.convert("RGB")

        if (target_width, target_height) != (src_width, src_height):
            work = work.resize((target_width, target_height), Image.Resampling.LANCZOS)

        dest_path.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp_name = tempfile.mkstemp(
            dir=dest_path.parent, prefix=f".{dest_path.name}.", suffix=".tmp"
        )
        os.close(fd)
        try:
            work.save(tmp_name, format="WEBP", quality=QUALITY)
            os.replace(tmp_name, dest_path)
        except BaseException:
            try:
                os.unlink(tmp_name)
            except OSError:
                pass
            raise


def validate_thumb(dest_path: Path, source_path: Path) -> tuple[int, int]:
    with Image.open(source_path) as source:
        src_width, src_height = source.size
        expect_alpha = has_alpha(source)
    expected_size = target_size(src_width, src_height)

    with Image.open(dest_path) as thumb:
        if thumb.format != "WEBP":
            raise RuntimeError(f"{dest_path}: format is {thumb.format}, expected WEBP")
        thumb.load()
        if thumb.size != expected_size:
            raise RuntimeError(
                f"{dest_path}: size {thumb.size}, expected {expected_size}"
            )
        if expect_alpha and thumb.mode != "RGBA":
            raise RuntimeError(f"{dest_path}: expected alpha, got mode {thumb.mode}")
        return thumb.size


def main() -> int:
    entries = parse_card_imports()
    expected_names = {f"{card_id}.webp" for card_id, _ in entries}

    missing_sources = [str(path) for _, path in entries if not path.is_file()]
    if missing_sources:
        print("Missing source images:", file=sys.stderr)
        for path in missing_sources:
            print(f"  {path}", file=sys.stderr)
        return 1

    if THUMBS_DIR.exists():
        unknown = sorted(
            entry.name
            for entry in THUMBS_DIR.iterdir()
            if entry.is_file() and entry.name not in expected_names
        )
        if unknown:
            print("Unknown files in card-thumbs directory:", file=sys.stderr)
            for name in unknown:
                print(f"  {name}", file=sys.stderr)
            return 1

    THUMBS_DIR.mkdir(parents=True, exist_ok=True)

    encoded = 0
    skipped = 0
    total_bytes = 0
    largest: tuple[int, str] = (0, "")

    for card_id, source_path in entries:
        dest_path = THUMBS_DIR / f"{card_id}.webp"
        if dest_path.exists():
            src_mtime = source_path.stat().st_mtime_ns
            dst_mtime = dest_path.stat().st_mtime_ns
            if dst_mtime >= src_mtime:
                skipped += 1
            else:
                encode_thumb(source_path, dest_path)
                encoded += 1
        else:
            encode_thumb(source_path, dest_path)
            encoded += 1

        validate_thumb(dest_path, source_path)
        size = dest_path.stat().st_size
        total_bytes += size
        if size > largest[0]:
            largest = (size, dest_path.name)

    total_mb = total_bytes / (1024 * 1024)
    print(f"Cards: {len(entries)} (encoded {encoded}, skipped {skipped})")
    print(f"Total size: {total_bytes} bytes ({total_mb:.2f} MiB)")
    print(f"Largest: {largest[1]} ({largest[0]} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
