#!/usr/bin/env python3
"""Crop Chinese card cells from TTS patch sheets and replace card images.

Usage:
  python scripts/import-tts-patch.py <patch-sheet-dir> [--mapping scripts/tts-patch-mapping.json]
                                     [--dry-run] [--image-database <dir>]

Each mapping entry names a card ID, the patch sheet file, the sheet grid
("<cols>x<rows>") and the cell (col, row). The cropped cell is resized to the
exact size of the existing card image so layout/aspect checks stay valid.
Original images are backed up to image-database/.backup/<timestamp>/ first.

After importing run: cd aeons-end-ui && npm run generate:images
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
from datetime import datetime
from pathlib import Path

from PIL import Image

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent
UI_SRC = REPO_ROOT / "aeons-end-ui" / "src"
IMPORTS_FILE = UI_SRC / "generated-image-imports.ts"
DEFAULT_MAPPING = SCRIPT_DIR / "tts-patch-mapping.json"
DEFAULT_IMAGE_DATABASE = REPO_ROOT / "image-database"
JPEG_QUALITY = 92


def parse_card_imports() -> dict[str, Path]:
    source = IMPORTS_FILE.read_text(encoding="utf-8")
    imports: dict[str, str] = {}
    for match in re.finditer(r"""import\s+(\w+)\s+from\s+(["'])(.+?)\2""", source):
        imports[match.group(1)] = match.group(3)
    block = re.search(r"export\s+const\s+CARD_IMAGE_IMPORTS[^=]*=\s*\{(.*?)\}", source, re.S)
    if not block:
        raise RuntimeError("CARD_IMAGE_IMPORTS not found")
    cards: dict[str, Path] = {}
    for match in re.finditer(r"(\w+)\s*:\s*(\w+)", block.group(1)):
        card_id, identifier = match.group(1), match.group(2)
        rel = imports.get(identifier)
        if rel is None:
            raise RuntimeError(f"Missing import for {identifier} ({card_id})")
        cards[card_id] = (UI_SRC / rel).resolve()
    return cards


def reroot_to_image_database(path: Path, image_database: Path) -> Path:
    normalized = str(path).replace("\\", "/")
    marker = "/image-database/"
    index = normalized.lower().rfind(marker)
    if index == -1:
        raise RuntimeError(f"image is outside image-database: {path}")
    return image_database / normalized[index + len(marker):]


def crop_cell(sheet_image: Image.Image, grid: str, col: int, row: int) -> Image.Image:
    gw, gh = (int(part) for part in grid.split("x"))
    width, height = sheet_image.size
    if not (0 <= col < gw and 0 <= row < gh):
        raise ValueError(f"cell ({col},{row}) outside grid {grid}")
    x0, x1 = round(col * width / gw), round((col + 1) * width / gw)
    y0, y1 = round(row * height / gh), round((row + 1) * height / gh)
    return sheet_image.crop((x0, y0, x1, y1))


def main() -> int:
    parser = argparse.ArgumentParser(description="Import Chinese TTS patch card cells into image-database.")
    parser.add_argument("patch_dir", help="directory containing the TTS patch sheet images")
    parser.add_argument("--mapping", default=str(DEFAULT_MAPPING), help="mapping JSON (default: scripts/tts-patch-mapping.json)")
    parser.add_argument("--dry-run", action="store_true", help="validate and list cards without modifying files")
    parser.add_argument("--image-database", default=str(DEFAULT_IMAGE_DATABASE), help="image-database root")
    args = parser.parse_args()

    patch_dir = Path(args.patch_dir).resolve()
    mapping_path = Path(args.mapping).resolve()
    image_database = Path(args.image_database).resolve()
    entries = json.loads(mapping_path.read_text(encoding="utf-8"))["cards"]
    card_paths = parse_card_imports()

    timestamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    backup_root = image_database / ".backup" / timestamp
    sheets: dict[str, Image.Image] = {}
    results = []
    errors = []

    for entry in entries:
        card_id, sheet_name, grid = entry["web_id"], entry["sheet"], entry["grid"]
        col, row = int(entry["col"]), int(entry["row"])
        target = card_paths.get(card_id)
        if target is None:
            errors.append(f"{card_id}: card ID not found in CARD_IMAGE_IMPORTS")
            continue
        target = reroot_to_image_database(target, image_database)
        if not target.exists():
            errors.append(f"{card_id}: target image missing: {target}")
            continue
        sheet_path = patch_dir / sheet_name
        if not sheet_path.exists():
            errors.append(f"{card_id}: patch sheet missing: {sheet_name}")
            continue
        try:
            if sheet_name not in sheets:
                sheets[sheet_name] = Image.open(sheet_path)
            cell = crop_cell(sheets[sheet_name], grid, col, row).convert("RGB")
            original = Image.open(target)
            width, height = original.size
            cell = cell.resize((width, height), Image.Resampling.LANCZOS)
            if not args.dry_run:
                backup_path = backup_root / target.relative_to(image_database)
                backup_path.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(target, backup_path)
                save_format = "PNG" if target.suffix.lower() == ".png" else "JPEG"
                if save_format == "JPEG":
                    cell.save(target, "JPEG", quality=JPEG_QUALITY)
                else:
                    cell.save(target, "PNG")
            results.append((card_id, entry["web_name"], grid, col, row, f"{width}x{height}"))
        except Exception as exc:  # noqa: BLE001 - report every bad entry and keep going
            errors.append(f"{card_id}: {exc}")

    mode = "DRY RUN" if args.dry_run else "IMPORTED"
    print(f"{mode}: {len(results)} cards, {len(sheets)} sheets")
    for card_id, name, grid, col, row, size in results:
        print(f"  {card_id:20s} {name:24s} {grid} cell=({col},{row}) -> {size}")
    if errors:
        print(f"ERRORS ({len(errors)}):")
        for line in errors:
            print("  " + line)
    if not args.dry_run and results:
        print(f"Backup: {backup_root}")
        print("Next: cd aeons-end-ui && npm run generate:images")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
