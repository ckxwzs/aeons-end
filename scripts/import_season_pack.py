#!/usr/bin/env python3
"""Manifest-driven importer for season card art, panels and accessories.

Commands:
  validate  <manifest>                         Structural checks only (no file writes)
  preflight <manifest> --role original|localized|both
                                               Resolve sources/targets without writing
  import    <manifest> --role ... --apply      Backup, write assets and emit import manifest
  review    <manifest> --output <dir>          Generate side-by-side review HTML and images

Manifest entries live in `cards`, `panels` and `accessories`. Each entry has an
`id`, optional `name`, a `target` relative to image-database, and source specs
for `original` / `localized` (or legacy top-level `sheet/grid/col/row` fields).
Source directories come from manifest `sources` (relative to the manifest file)
or CLI `--original-dir` / `--localized-dir`; no machine-specific paths are
stored in the script. Cards without `target` can resolve their target from
`aeons-end-ui/src/generated-image-imports.ts` (or `--card-imports`).

`preflight` and `import` never modify image-database unless `import --apply` is
used. Applied imports always back up replaced files to
`<image-database>/.backup/<timestamp>/` and write `manifest.json` plus
`import-manifest.json` there.

After a real import run: cd aeons-end-ui && npm run generate:images
"""

from __future__ import annotations

import argparse
import copy
import hashlib
import html
import io
import json
import os
import re
import sys
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any

from PIL import Image

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent
DEFAULT_IMAGE_DATABASE = REPO_ROOT / "image-database"
DEFAULT_CARD_IMPORTS = REPO_ROOT / "aeons-end-ui" / "src" / "generated-image-imports.ts"
SUPPORTED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}
ID_PATTERN = re.compile(r"^[a-z0-9][a-z0-9_-]*$")
GRID_PATTERN = re.compile(r"^([1-9][0-9]*)x([1-9][0-9]*)$")


@dataclass
class SourceSpec:
    kind: str  # "cell" or "file"
    sheet: str | None = None
    file: str | None = None
    grid: str | None = None
    col: Any = None
    row: Any = None
    width: int | None = None


@dataclass
class Entry:
    category: str
    id: str = ""
    name: str = ""
    target: str | None = None
    original: SourceSpec | None = None
    localized: SourceSpec | None = None
    localized_inherited: bool = False
    localized_explicit: bool = False
    notes: str = ""
    index: int = 0
    label: str = ""


@dataclass
class Manifest:
    schema_version: int = 1
    season: str = ""
    title: str = ""
    description: str = ""
    sources: dict[str, str] = field(default_factory=dict)
    width: int | None = None
    jpeg_quality: int = 95
    fallback_to_original: bool = False
    entries: list[Entry] = field(default_factory=list)


@dataclass
class PlannedAction:
    entry: Entry
    category: str
    role: str
    source_role: str
    fallback: bool
    source: SourceSpec
    source_root: Path
    source_path: Path
    target_rel: str
    target_path: Path
    output_size: tuple[int, int]
    action: str


@dataclass
class Plan:
    manifest: Manifest
    requested_role: str
    actions: list[PlannedAction] = field(default_factory=list)
    skipped: list[dict[str, Any]] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def format_size(size: tuple[int, int]) -> str:
    return f"{size[0]}x{size[1]}"


def validate_relative_path(value: Any, field_name: str, errors: list[str]) -> str | None:
    if not isinstance(value, str) or not value:
        errors.append(f"{field_name}: path must be a non-empty string")
        return None
    if "\x00" in value:
        errors.append(f"{field_name}: path contains a NUL byte")
        return None
    if "\\" in value:
        errors.append(f"{field_name}: path must use forward slashes: {value}")
        return None
    if value.startswith("/") or re.match(r"^[A-Za-z]:", value):
        errors.append(f"{field_name}: path must be relative: {value}")
        return None
    parts = value.split("/")
    if any(part in ("", ".", "..") for part in parts):
        errors.append(f"{field_name}: path escapes its root or has empty segments: {value}")
        return None
    return value


def parse_source(value: Any, label: str, errors: list[str]) -> SourceSpec | None:
    if isinstance(value, str):
        return SourceSpec(kind="file", file=value)
    if not isinstance(value, dict):
        errors.append(f"{label}: source must be a file path or an object")
        return None

    has_cell = any(key in value for key in ("sheet", "grid", "col", "row"))
    has_file = "file" in value
    if has_cell and has_file:
        errors.append(f"{label}: source cannot mix file and sheet cell fields")
        return None
    width = value.get("width")
    if width is not None:
        if isinstance(width, bool) or not isinstance(width, int) or width <= 0:
            errors.append(f"{label}: width must be a positive integer")
            width = None

    if has_file:
        file_value = value.get("file")
        if not isinstance(file_value, str) or not file_value:
            errors.append(f"{label}: file source requires a non-empty file string")
            return None
        return SourceSpec(kind="file", file=file_value, width=width)

    if has_cell:
        missing = [key for key in ("sheet", "grid", "col", "row") if key not in value]
        if missing:
            errors.append(f"{label}: cell source missing {', '.join(missing)}")
            return None
        return SourceSpec(
            kind="cell",
            sheet=value.get("sheet"),
            grid=value.get("grid"),
            col=value.get("col"),
            row=value.get("row"),
            width=width,
        )

    errors.append(f"{label}: source requires either file or sheet/grid/col/row")
    return None


def normalize_manifest(data: Any) -> tuple[Manifest, list[str]]:
    errors: list[str] = []
    manifest = Manifest()
    if not isinstance(data, dict):
        return manifest, ["manifest root must be a JSON object"]

    schema_version = data.get("schemaVersion", 1)
    if isinstance(schema_version, bool) or not isinstance(schema_version, int) or schema_version != 1:
        errors.append(f"schemaVersion: expected 1, got {schema_version!r}")
    else:
        manifest.schema_version = schema_version

    for key in ("season", "title", "description"):
        value = data.get(key, "")
        if value is None:
            value = ""
        if not isinstance(value, str):
            errors.append(f"{key}: must be a string")
        else:
            setattr(manifest, key, value)

    sources = data.get("sources", {})
    if sources is None:
        sources = {}
    if not isinstance(sources, dict):
        errors.append("sources: must be an object with original/localized directories")
    else:
        for key, value in sources.items():
            if key not in ("original", "localized"):
                errors.append(f"sources.{key}: unknown source directory key")
                continue
            rel = validate_relative_path(value, f"sources.{key}", errors)
            if rel is not None:
                manifest.sources[key] = rel

    defaults = data.get("defaults", {})
    if defaults is None:
        defaults = {}
    if not isinstance(defaults, dict):
        errors.append("defaults: must be an object")
    else:
        width = defaults.get("width")
        if width is not None:
            if isinstance(width, bool) or not isinstance(width, int) or width <= 0:
                errors.append("defaults.width: must be a positive integer")
            else:
                manifest.width = width
        quality = defaults.get("jpegQuality", 95)
        if isinstance(quality, bool) or not isinstance(quality, int) or not 1 <= quality <= 100:
            errors.append("defaults.jpegQuality: must be an integer between 1 and 100")
        else:
            manifest.jpeg_quality = quality
        fallback = defaults.get("fallbackToOriginal", False)
        if not isinstance(fallback, bool):
            errors.append("defaults.fallbackToOriginal: must be true or false")
        else:
            manifest.fallback_to_original = fallback

    top_fallback = data.get("fallbackToOriginal")
    if top_fallback is not None:
        if not isinstance(top_fallback, bool):
            errors.append("fallbackToOriginal: must be true or false")
        else:
            manifest.fallback_to_original = top_fallback

    total = 0
    for category in ("cards", "panels", "accessories"):
        raw_group = data.get(category, [])
        if raw_group is None:
            raw_group = []
        if not isinstance(raw_group, list):
            errors.append(f"{category}: must be a list")
            continue
        for index, raw in enumerate(raw_group):
            total += 1
            label = f"{category}[{index}]"
            if not isinstance(raw, dict):
                errors.append(f"{label}: entry must be an object")
                continue

            entry = Entry(category=category, index=index, label=label)
            raw_id = raw.get("id", raw.get("web_id"))
            if not isinstance(raw_id, str):
                errors.append(f"{label}: id must be a string")
                raw_id = ""
            entry.id = raw_id
            if raw_id:
                entry.label = f"{label} ({raw_id})"

            raw_name = raw.get("name", raw.get("web_name"))
            if raw_name is None:
                raw_name = raw_id
            if not isinstance(raw_name, str):
                errors.append(f"{entry.label}: name must be a string")
                raw_name = raw_id
            entry.name = raw_name

            raw_target = raw.get("target")
            if raw_target is not None and not isinstance(raw_target, str):
                errors.append(f"{entry.label}: target must be a string")
                raw_target = None
            entry.target = raw_target

            notes = raw.get("notes", "")
            if notes is not None and not isinstance(notes, str):
                errors.append(f"{entry.label}: notes must be a string")
                notes = ""
            entry.notes = notes or ""

            shorthand: SourceSpec | None = None
            if any(key in raw for key in ("sheet", "grid", "col", "row")):
                if all(key in raw for key in ("sheet", "grid", "col", "row")):
                    cell_dict = {key: raw[key] for key in ("sheet", "grid", "col", "row")}
                    if "width" in raw:
                        cell_dict["width"] = raw["width"]
                    shorthand = parse_source(cell_dict, f"{entry.label} shorthand", errors)
                else:
                    errors.append(f"{entry.label}: top-level cell fields require sheet, grid, col, row")

            original_raw = raw.get("original", raw.get("en"))
            if original_raw is not None:
                entry.original = parse_source(original_raw, f"{entry.label} original", errors)
            elif shorthand is not None:
                entry.original = copy.copy(shorthand)
            elif "file" in raw:
                entry.original = parse_source(raw["file"], f"{entry.label} original", errors)
            elif "source" in raw:
                entry.original = parse_source(raw["source"], f"{entry.label} original", errors)

            localized_key = next((key for key in ("localized", "patch", "zh") if key in raw), None)
            if localized_key is not None:
                entry.localized_explicit = True
                value = raw[localized_key]
                if value is None or value is False:
                    entry.localized = None
                else:
                    entry.localized = parse_source(value, f"{entry.label} localized", errors)
            elif shorthand is not None:
                entry.localized = copy.copy(shorthand)
                entry.localized_inherited = True

            manifest.entries.append(entry)

    if total == 0:
        errors.append("manifest has no entries in cards, panels or accessories")
    return manifest, errors


def load_card_import_map(path: Path) -> dict[str, str]:
    source = path.read_text(encoding="utf-8")
    imports: dict[str, str] = {}
    for match in re.finditer(r"""import\s+(\w+)\s+from\s+(["'])(.+?)\2""", source):
        imports[match.group(1)] = match.group(3)
    block = re.search(r"export\s+const\s+CARD_IMAGE_IMPORTS[^=]*=\s*\{(.*?)\}", source, re.S)
    if not block:
        raise ValueError(f"CARD_IMAGE_IMPORTS not found in {path}")
    cards: dict[str, str] = {}
    for match in re.finditer(r"(\w+)\s*:\s*(\w+)", block.group(1)):
        card_id, identifier = match.group(1), match.group(2)
        rel = imports.get(identifier)
        if rel is None:
            continue
        normalized = rel.replace("\\", "/")
        marker = "/image-database/"
        index = normalized.lower().rfind(marker)
        if index == -1:
            continue
        cards[card_id] = normalized[index + len(marker):]
    return cards


def parse_grid(grid: Any, label: str, errors: list[str]) -> tuple[int, int] | None:
    if not isinstance(grid, str):
        errors.append(f"{label}: grid must be a string like 10x7")
        return None
    match = GRID_PATTERN.fullmatch(grid)
    if not match:
        errors.append(f"{label}: invalid grid '{grid}' (expected COLSxROWS, both positive ints)")
        return None
    return int(match.group(1)), int(match.group(2))


def validate_cell_source(source: SourceSpec, label: str, errors: list[str]) -> None:
    rel = validate_relative_path(source.sheet, f"{label}.sheet", errors)
    if rel is not None:
        source.sheet = rel
    grid = parse_grid(source.grid, f"{label}.grid", errors)
    if isinstance(source.col, bool) or not isinstance(source.col, int):
        errors.append(f"{label}.col: must be an integer")
        return
    if isinstance(source.row, bool) or not isinstance(source.row, int):
        errors.append(f"{label}.row: must be an integer")
        return
    if grid is None:
        return
    gw, gh = grid
    if not 0 <= source.col < gw:
        errors.append(f"{label}.col: {source.col} out of bounds for grid {source.grid}")
    if not 0 <= source.row < gh:
        errors.append(f"{label}.row: {source.row} out of bounds for grid {source.grid}")


def validate_manifest(
    data: Any,
    *,
    require_targets: bool = False,
    card_imports_path: Path | None = None,
) -> tuple[Manifest, list[str], list[str]]:
    manifest, errors = normalize_manifest(data)
    warnings: list[str] = []
    card_map: dict[str, str] | None = None
    card_map_error: str | None = None

    seen_ids: dict[str, str] = {}
    seen_targets: dict[str, str] = {}
    seen_cells: dict[tuple[Any, ...], str] = {}

    needs_card_map = require_targets and any(
        entry.category == "cards" and entry.target is None for entry in manifest.entries
    )
    if needs_card_map and card_imports_path is not None:
        try:
            card_map = load_card_import_map(card_imports_path)
        except Exception as exc:  # noqa: BLE001 - report manifest/tool input errors together
            card_map_error = f"cannot load card imports {card_imports_path}: {exc}"

    for entry in manifest.entries:
        if not entry.id:
            errors.append(f"{entry.label}: id is required")
        elif not ID_PATTERN.fullmatch(entry.id):
            errors.append(f"{entry.label}: invalid id '{entry.id}' (expected lowercase snake/kebab case)")
        else:
            previous = seen_ids.get(entry.id)
            if previous is not None:
                errors.append(f"{entry.label}: duplicate id '{entry.id}' (already used by {previous})")
            else:
                seen_ids[entry.id] = entry.category

        for role_name, source in (("original", entry.original), ("localized", entry.localized)):
            if source is None:
                continue
            source_label = f"{entry.label} {role_name}"
            if source.kind == "cell":
                validate_cell_source(source, source_label, errors)
            elif source.kind == "file":
                if source.file is not None:
                    rel = validate_relative_path(source.file, f"{source_label}.file", errors)
                    if rel is not None:
                        source.file = rel

            if source.kind == "cell" and source.sheet and source.grid and isinstance(source.col, int) and not isinstance(source.col, bool) and isinstance(source.row, int) and not isinstance(source.row, bool):
                key = (role_name, source.sheet.lower(), source.grid, source.col, source.row)
                previous = seen_cells.get(key)
                if previous is not None:
                    errors.append(
                        f"{source_label}: duplicate source cell {source.sheet} {source.grid} "
                        f"({source.col},{source.row}) (already used by {previous})"
                    )
                else:
                    seen_cells[key] = entry.id or entry.label

        if entry.original is None and entry.localized is None:
            errors.append(f"{entry.label}: entry needs an original or localized source")

        target = entry.target
        if target is None and entry.category == "cards" and card_map is not None:
            resolved = card_map.get(entry.id)
            if resolved is not None:
                target = resolved
                entry.target = resolved
                if not isinstance(target, str):
                    errors.append(f"{entry.label}: resolved target is not a string")
                    target = None
        if target is None:
            if require_targets:
                if card_map_error and entry.category == "cards":
                    errors.append(f"{entry.label}: missing target; {card_map_error}")
                else:
                    errors.append(f"{entry.label}: target is required")
            continue

        rel_target = validate_relative_path(target, f"{entry.label} target", errors)
        if rel_target is None:
            continue
        entry.target = rel_target
        suffix = Path(rel_target).suffix.lower()
        if suffix not in SUPPORTED_EXTENSIONS:
            errors.append(f"{entry.label} target: unsupported image extension '{suffix}'")
        parts = [part.lower() for part in rel_target.split("/")]
        if any(part in (".backup", ".git") for part in parts):
            errors.append(f"{entry.label} target: path must not point into {'.backup/.git'}: {rel_target}")
            continue
        target_key = rel_target.lower()
        previous = seen_targets.get(target_key)
        if previous is not None:
            errors.append(f"{entry.label}: duplicate target '{rel_target}' (already used by {previous})")
        else:
            seen_targets[target_key] = entry.id or entry.label

    if card_map_error and card_map is None:
        errors.append(card_map_error)

    return manifest, errors, warnings


def resolve_root(
    cli_value: str | None,
    manifest_value: str | None,
    manifest_dir: Path,
) -> Path | None:
    if cli_value:
        return Path(cli_value).expanduser().resolve()
    if manifest_value:
        return (manifest_dir / manifest_value).resolve()
    return None


def top_shorthand_roots(
    manifest: Manifest,
    role: str,
    manifest_dir: Path,
    original_dir: str | None,
    localized_dir: str | None,
    fallback_original: bool,
) -> tuple[Path | None, Path | None, list[str], list[str]]:
    errors: list[str] = []
    notes: list[str] = []
    original_root = resolve_root(original_dir, manifest.sources.get("original"), manifest_dir)
    localized_root = resolve_root(localized_dir, manifest.sources.get("localized"), manifest_dir)
    has_original = any(entry.original is not None for entry in manifest.entries)
    has_localized = any(entry.localized is not None for entry in manifest.entries)

    if role in ("original", "both") and has_original:
        if original_root is None:
            errors.append(
                "original source directory is not configured (set sources.original or --original-dir)"
            )
        elif not original_root.is_dir():
            errors.append(f"original source directory not found: {original_root}")

    needs_original_fallback = (
        role in ("localized", "both")
        and fallback_original
        and any(entry.localized is None and entry.original is not None for entry in manifest.entries)
    )
    if needs_original_fallback:
        if original_root is None:
            errors.append(
                "original source directory is not configured for localized fallback "
                "(set sources.original or --original-dir)"
            )
        elif not original_root.is_dir():
            errors.append(f"original source directory not found: {original_root}")

    if role in ("localized", "both"):
        explicit_localized = any(
            entry.localized_explicit and entry.localized is not None for entry in manifest.entries
        )
        if localized_root is not None and not localized_root.is_dir():
            errors.append(f"localized source directory not found: {localized_root}")
            localized_root = None
        elif role == "localized" and has_localized and localized_root is None:
            errors.append(
                "localized source directory is not configured (set sources.localized or --localized-dir)"
            )
        elif role == "both" and localized_root is None and explicit_localized:
            errors.append(
                "localized sources are declared but localized source directory is not configured "
                "(set sources.localized or --localized-dir)"
            )
        elif role == "both" and localized_root is None and has_localized:
            notes.append("localized phase skipped: no localized source directory configured")
    else:
        localized_root = None

    deduped: list[str] = []
    for error in errors:
        if error not in deduped:
            deduped.append(error)
    return original_root, localized_root, deduped, notes


def crop_cell(image: Image.Image, grid: str, col: int, row: int) -> Image.Image:
    match = GRID_PATTERN.fullmatch(grid)
    if not match:
        raise ValueError(f"invalid grid: {grid}")
    gw, gh = int(match.group(1)), int(match.group(2))
    width, height = image.size
    if not (0 <= col < gw and 0 <= row < gh):
        raise ValueError(f"cell ({col},{row}) outside grid {grid}")
    x0, x1 = round(col * width / gw), round((col + 1) * width / gw)
    y0, y1 = round(row * height / gh), round((row + 1) * height / gh)
    if not (0 <= x0 < x1 <= width and 0 <= y0 < y1 <= height):
        raise ValueError(f"cell ({col},{row}) crop out of image bounds {image.size}")
    return image.crop((x0, y0, x1, y1))


def read_image(path: Path) -> Image.Image:
    with Image.open(path) as image:
        image.load()
        return image.copy()


def load_source_image(spec: SourceSpec, root: Path, cache: dict[tuple[Any, ...], Image.Image]) -> Image.Image:
    if spec.kind == "cell":
        assert spec.sheet is not None and spec.grid is not None
        path = root.joinpath(*spec.sheet.split("/"))
        key = ("sheet", str(path))
        if key not in cache:
            cache[key] = read_image(path)
        return crop_cell(cache[key], spec.grid, spec.col, spec.row)
    assert spec.file is not None
    path = root.joinpath(*spec.file.split("/"))
    return read_image(path)


def source_description(source: SourceSpec) -> dict[str, Any]:
    if source.kind == "cell":
        return {
            "kind": "cell",
            "sheet": source.sheet,
            "grid": source.grid,
            "col": source.col,
            "row": source.row,
            **({"width": source.width} if source.width is not None else {}),
        }
    return {
        "kind": "file",
        "file": source.file,
        **({"width": source.width} if source.width is not None else {}),
    }


def target_path_for(image_database: Path, rel_target: str) -> Path:
    target = image_database.joinpath(*rel_target.split("/"))
    root_resolved = image_database.resolve()
    target_resolved = target.resolve()
    try:
        target_resolved.relative_to(root_resolved)
    except ValueError as exc:
        raise ValueError(f"target escapes image-database: {rel_target}") from exc
    return target_resolved


def compute_output_size(image: Image.Image, width: int | None, existing: tuple[int, int] | None) -> tuple[int, int]:
    if existing is not None:
        return existing
    if width is not None:
        if image.width <= 0:
            raise ValueError("source image has zero width")
        return width, max(1, round(image.height * width / image.width))
    return image.size


def plan_role(
    manifest: Manifest,
    plan: Plan,
    role: str,
    root: Path | None,
    image_database: Path,
    fallback_original: bool,
    original_root: Path | None = None,
    planned_targets: dict[str, tuple[int, int]] | None = None,
) -> None:
    if planned_targets is None:
        planned_targets = {}
    sheet_cache: dict[tuple[Any, ...], Image.Image] = {}
    for entry in manifest.entries:
        source: SourceSpec | None
        source_role = role
        fallback = False
        effective_root = root
        if role == "original":
            source = entry.original
        else:
            source = entry.localized
            if source is None and fallback_original and entry.original is not None:
                source = entry.original
                source_role = "original"
                fallback = True
                effective_root = original_root
        if source is None:
            plan.skipped.append(
                {
                    "id": entry.id,
                    "category": entry.category,
                    "role": role,
                    "reason": "no localized source" if role == "localized" else "no original source",
                }
            )
            continue
        if effective_root is None:
            plan.errors.append(f"{entry.label} [{role}]: source directory is not configured")
            continue
        if entry.target is None:
            plan.errors.append(f"{entry.label} [{role}]: target is not resolved")
            continue
        assert source.kind in ("cell", "file")
        rel_source = source.sheet if source.kind == "cell" else source.file
        assert rel_source is not None
        source_path = effective_root.joinpath(*rel_source.split("/"))
        if not source_path.is_file():
            plan.errors.append(f"{entry.label} [{role}]: source file missing: {rel_source}")
            continue
        try:
            image = load_source_image(source, effective_root, sheet_cache)
        except Exception as exc:  # noqa: BLE001 - keep validating remaining entries
            plan.errors.append(f"{entry.label} [{role}]: failed to read {rel_source}: {exc}")
            continue

        try:
            target_path = target_path_for(image_database, entry.target)
        except Exception as exc:  # noqa: BLE001
            plan.errors.append(f"{entry.label} [{role}]: {exc}")
            continue

        target_key = entry.target.lower()
        existing_size: tuple[int, int] | None = planned_targets.get(target_key)
        if existing_size is None and target_path.exists():
            if not target_path.is_file():
                plan.errors.append(f"{entry.label} [{role}]: target is not a file: {entry.target}")
                continue
            try:
                with Image.open(target_path) as current:
                    current.load()
                    existing_size = current.size
            except Exception as exc:  # noqa: BLE001
                plan.errors.append(f"{entry.label} [{role}]: cannot read existing target {entry.target}: {exc}")
                continue

        width = source.width if source.width is not None else manifest.width
        try:
            output_size = compute_output_size(image, width, existing_size)
        except Exception as exc:  # noqa: BLE001
            plan.errors.append(f"{entry.label} [{role}]: {exc}")
            continue

        action = "replace" if existing_size is not None else "create"
        planned_targets[target_key] = output_size
        plan.actions.append(
            PlannedAction(
                entry=entry,
                category=entry.category,
                role=role,
                source_role=source_role,
                fallback=fallback,
                source=source,
                source_root=effective_root,
                source_path=source_path,
                target_rel=entry.target,
                target_path=target_path,
                output_size=output_size,
                action=action,
            )
        )


def build_plan(
    manifest: Manifest,
    manifest_path: Path,
    *,
    role: str,
    original_dir: str | None,
    localized_dir: str | None,
    image_database: Path,
    fallback_original: bool,
) -> Plan:
    plan = Plan(manifest=manifest, requested_role=role)
    manifest_dir = manifest_path.resolve().parent
    original_root, localized_root, root_errors, notes = top_shorthand_roots(
        manifest, role, manifest_dir, original_dir, localized_dir, fallback_original
    )
    plan.errors.extend(root_errors)
    plan.notes.extend(notes)
    if plan.errors:
        return plan

    do_original = role in ("original", "both")
    do_localized = role in ("localized", "both") and localized_root is not None
    planned_targets: dict[str, tuple[int, int]] = {}
    if do_original:
        plan_role(
            manifest, plan, "original", original_root, image_database, False, planned_targets=planned_targets
        )
    if do_localized:
        plan_role(
            manifest,
            plan,
            "localized",
            localized_root,
            image_database,
            fallback_original,
            original_root,
            planned_targets=planned_targets,
        )
    return plan


def plan_to_dict(plan: Plan, manifest_path: Path) -> dict[str, Any]:
    actions = []
    for action in plan.actions:
        actions.append(
            {
                "id": action.entry.id,
                "name": action.entry.name,
                "category": action.category,
                "role": action.role,
                "sourceRole": action.source_role,
                "fallback": action.fallback,
                "source": source_description(action.source),
                "target": action.target_rel,
                "outputSize": format_size(action.output_size),
                "action": action.action,
            }
        )
    counts = {
        "actions": len(plan.actions),
        "create": sum(1 for a in plan.actions if a.action == "create"),
        "replace": sum(1 for a in plan.actions if a.action == "replace"),
        "skipped": len(plan.skipped),
        "errors": len(plan.errors),
    }
    return {
        "manifest": str(manifest_path),
        "role": plan.requested_role,
        "summary": counts,
        "actions": actions,
        "skipped": plan.skipped,
        "notes": plan.notes,
        "errors": plan.errors,
    }


def encode_image(image: Image.Image, target_suffix: str, jpeg_quality: int) -> bytes:
    suffix = target_suffix.lower()
    buffer = io.BytesIO()
    if suffix in (".jpg", ".jpeg"):
        image.convert("RGB").save(buffer, "JPEG", quality=jpeg_quality, optimize=True)
    elif suffix == ".png":
        output = image
        if output.mode == "P":
            output = output.convert("RGBA")
        elif output.mode not in ("RGB", "RGBA", "L", "LA"):
            output = output.convert("RGBA" if "transparency" in output.info else "RGB")
        output.save(buffer, "PNG", optimize=True)
    elif suffix == ".webp":
        output = image.convert("RGBA") if image.mode in ("RGBA", "LA", "P") else image.convert("RGB")
        output.save(buffer, "WEBP", quality=jpeg_quality, method=6)
    else:
        raise ValueError(f"unsupported target extension: {suffix}")
    return buffer.getvalue()


def choose_backup_directory(image_database: Path, requested: str | None) -> Path:
    if requested:
        directory = Path(requested).expanduser().resolve()
        if directory.exists():
            if not directory.is_dir():
                raise ValueError(f"backup path is not a directory: {directory}")
            if any(directory.iterdir()):
                raise ValueError(f"backup directory is not empty: {directory}")
        return directory
    base_name = datetime.now().strftime("%Y%m%d-%H%M%S")
    suffix = 1
    while True:
        name = base_name if suffix == 1 else f"{base_name}-{suffix}"
        candidate = image_database / ".backup" / name
        if not candidate.exists():
            return candidate.resolve()
        suffix += 1


def record_import_action(
    action: PlannedAction,
    status: str,
    before_hash: str | None,
    after_hash: str,
    backup_rel: str | None,
) -> dict[str, Any]:
    return {
        "id": action.entry.id,
        "name": action.entry.name,
        "category": action.category,
        "role": action.role,
        "sourceRole": action.source_role,
        "fallback": action.fallback,
        "source": source_description(action.source),
        "target": action.target_rel,
        "outputSize": format_size(action.output_size),
        "action": status,
        "sha256Before": before_hash,
        "sha256After": after_hash,
        "backup": backup_rel,
    }


def execute_import(
    plan: Plan,
    manifest_path: Path,
    *,
    image_database: Path,
    backup_dir: str | None,
) -> tuple[dict[str, Any] | None, list[str]]:
    if plan.errors:
        return None, list(plan.errors)

    sheet_cache: dict[tuple[Any, ...], Image.Image] = {}
    rendered: list[tuple[PlannedAction, bytes, str]] = []
    render_errors: list[str] = []
    for action in plan.actions:
        try:
            image = load_source_image(action.source, action.source_root, sheet_cache)
            if image.size != action.output_size:
                image = image.resize(action.output_size, Image.Resampling.LANCZOS)
            data = encode_image(image, Path(action.target_rel).suffix, plan.manifest.jpeg_quality)
            rendered.append((action, data, sha256_bytes(data)))
        except Exception as exc:  # noqa: BLE001
            render_errors.append(f"{action.entry.label} [{action.role}]: failed to render: {exc}")
    if render_errors:
        return None, render_errors

    try:
        backup_root = choose_backup_directory(image_database, backup_dir)
    except Exception as exc:  # noqa: BLE001
        return None, [str(exc)]

    preexisting: dict[str, bytes] = {}
    for action, _, _ in rendered:
        key = action.target_path.resolve().as_posix()
        if key not in preexisting and action.target_path.exists():
            try:
                preexisting[key] = action.target_path.read_bytes()
            except Exception as exc:  # noqa: BLE001
                return None, [f"cannot read existing target {action.target_rel}: {exc}"]

    current_hashes = {key: sha256_bytes(data) for key, data in preexisting.items()}
    planned_status: list[dict[str, Any]] = []
    touched: set[str] = set()
    for action, _, after_hash in rendered:
        key = action.target_path.resolve().as_posix()
        before_hash = current_hashes.get(key)
        if before_hash is None:
            status = "create"
        elif before_hash == after_hash:
            status = "identical"
        else:
            status = "replace"
        if status != "identical":
            current_hashes[key] = after_hash
            touched.add(key)
        planned_status.append(
            {
                "key": key,
                "status": status,
                "before_hash": before_hash,
                "after_hash": after_hash,
            }
        )

    backup_root.mkdir(parents=True, exist_ok=True)
    backup_entries: list[dict[str, Any]] = []
    backup_paths: dict[str, str] = {}
    for key in sorted(touched):
        if key not in preexisting:
            continue
        target_rel = Path(key).resolve().relative_to(image_database.resolve()).as_posix()
        backup_path = backup_root.joinpath(*target_rel.split("/"))
        backup_path.parent.mkdir(parents=True, exist_ok=True)
        original_bytes = preexisting[key]
        backup_path.write_bytes(original_bytes)
        if sha256_bytes(backup_path.read_bytes()) != sha256_bytes(original_bytes):
            return None, [f"backup verification failed: {target_rel}"]
        backup_rel = backup_path.resolve().relative_to(backup_root.resolve()).as_posix()
        backup_paths[key] = backup_rel
        backup_entries.append(
            {
                "target": target_rel,
                "backup": backup_rel,
                "sha256Before": sha256_bytes(original_bytes),
                "bytesBefore": len(original_bytes),
            }
        )

    created_at = datetime.now().astimezone().isoformat(timespec="seconds")
    backup_manifest = {
        "schemaVersion": 1,
        "kind": "season-import-backup",
        "createdAt": created_at,
        "manifest": str(manifest_path),
        "imageDatabase": str(image_database),
        "entries": backup_entries,
    }
    (backup_root / "manifest.json").write_text(
        json.dumps(backup_manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )

    import_entries: list[dict[str, Any]] = []
    errors: list[str] = []
    for (action, data, after_hash), status_info in zip(rendered, planned_status):
        status = status_info["status"]
        before_hash = status_info["before_hash"]
        backup_rel = backup_paths.get(status_info["key"])
        if status != "identical":
            try:
                action.target_path.parent.mkdir(parents=True, exist_ok=True)
                temporary = action.target_path.with_name(
                    f"{action.target_path.name}.season-import-{os.getpid()}.tmp"
                )
                try:
                    temporary.write_bytes(data)
                    os.replace(temporary, action.target_path)
                finally:
                    if temporary.exists():
                        temporary.unlink()
                written = action.target_path.read_bytes()
                if sha256_bytes(written) != after_hash:
                    raise ValueError("written file hash mismatch")
            except Exception as exc:  # noqa: BLE001
                errors.append(f"{action.target_rel}: write failed: {exc}")
        import_entries.append(
            record_import_action(action, status, before_hash, after_hash, backup_rel)
        )

    summary = {
        "total": len(import_entries),
        "created": sum(1 for item in import_entries if item["action"] == "create"),
        "replaced": sum(1 for item in import_entries if item["action"] == "replace"),
        "identical": sum(1 for item in import_entries if item["action"] == "identical"),
        "skipped": len(plan.skipped),
        "fallback": sum(1 for item in import_entries if item["fallback"]),
        "backedUpFiles": len(backup_entries),
        "errors": len(errors),
    }
    import_manifest = {
        "schemaVersion": 1,
        "kind": "season-import-manifest",
        "createdAt": created_at,
        "manifest": str(manifest_path),
        "requestedRole": plan.requested_role,
        "imageDatabase": str(image_database),
        "backupDirectory": str(backup_root),
        "summary": summary,
        "entries": import_entries,
        "skipped": plan.skipped,
        "errors": errors,
    }
    import_manifest_path = backup_root / "import-manifest.json"
    import_manifest_path.write_text(
        json.dumps(import_manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    report = {
        "summary": summary,
        "backupDirectory": str(backup_root),
        "backupManifest": str(backup_root / "manifest.json"),
        "importManifest": str(import_manifest_path),
        "entries": import_entries,
    }
    return report, errors


def png_bytes(image: Image.Image) -> bytes:
    buffer = io.BytesIO()
    output = image
    if output.mode == "P":
        output = output.convert("RGBA")
    elif output.mode not in ("RGB", "RGBA", "L", "LA"):
        output = output.convert("RGB")
    output.save(buffer, "PNG", optimize=True)
    return buffer.getvalue()


def make_pair_image(
    original: Image.Image | None,
    localized: Image.Image | None,
    category: str,
) -> bytes:
    box_sizes = {"cards": (240, 336), "panels": (300, 400), "accessories": (300, 300)}
    box_w, box_h = box_sizes.get(category, (300, 360))
    canvas = Image.new("RGB", (box_w * 2, box_h), (20, 20, 20))

    def paste_fit(image: Image.Image, x_offset: int) -> None:
        converted = image.convert("RGB")
        max_w, max_h = box_w - 16, box_h - 16
        scale = min(max_w / converted.width, max_h / converted.height)
        size = (max(1, round(converted.width * scale)), max(1, round(converted.height * scale)))
        resized = converted.resize(size, Image.Resampling.LANCZOS)
        x = x_offset + (box_w - resized.width) // 2
        y = (box_h - resized.height) // 2
        canvas.paste(resized, (x, y))

    if original is not None:
        paste_fit(original, 0)
    if localized is not None:
        paste_fit(localized, box_w)
    buffer = io.BytesIO()
    canvas.save(buffer, "PNG", optimize=True)
    return buffer.getvalue()


def render_review_html(manifest: Manifest, items: list[dict[str, Any]]) -> str:
    title = manifest.title or (f"{manifest.season} 素材对照" if manifest.season else "赛季素材对照")
    description = manifest.description or "中英文素材并排对照页。"
    articles: list[str] = []
    for item in items:
        entry: Entry = item["entry"]
        original = item.get("original") is not None
        localized = item.get("localized") is not None
        links = []
        if original:
            links.append(f'<a href="crops/{entry.id}_original.png">原图</a>')
        if localized:
            links.append(f'<a href="crops/{entry.id}_localized.png">汉化</a>')
        target = html.escape(entry.target or "(由卡牌导入映射解析)")
        notes = f' <b>{html.escape(entry.notes)}</b>' if entry.notes else ""
        flags = []
        if not original:
            flags.append("缺原图")
        if not localized:
            flags.append("无汉化源")
        flag_text = f" · {html.escape(' / '.join(flags))}" if flags else ""
        articles.append(
            "<article>"
            f"<strong>{html.escape(entry.id)} · {html.escape(entry.name)}</strong>"
            f" <span>{html.escape(entry.category)}</span>{flag_text}{notes}<br>"
            f"<small>{target}</small><br>"
            f"{' · '.join(links)}"
            f'<a href="pairs/{entry.id}.png"><img loading="lazy" src="pairs/{entry.id}.png" '
            f'alt="{html.escape(entry.id, quote=True)}"></a>'
            "</article>"
        )
    total = len(items)
    head = (
        '<!doctype html><html lang="zh-CN"><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        f"<title>{html.escape(title)}</title>"
        "<style>body{background:#121a24;color:#f4f5f8;margin:3vw;font:16px/1.6 system-ui}"
        "input{padding:.7em;width:min(25em,85%)}"
        "main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,540px),1fr));gap:18px}"
        "article{background:#202c39;padding:12px}img{width:100%;display:block}b{color:#ffcf74}"
        "a{color:#abe0ff}header{position:sticky;top:0;background:#121a24;padding:8px 0}"
        "small{color:#9fb3c8}</style>"
        f"<h1>{html.escape(title)}</h1><p>{html.escape(description)}</p>"
        '<header><input id="q" placeholder="按 ID、牌名、目标路径或备注搜索" type="search">'
        f'<output id="count">{total} / {total}</output></header><main>'
    )
    tail = (
        "</main><script>"
        "const q=document.getElementById('q');const out=document.getElementById('count');"
        "const items=[...document.querySelectorAll('article')];"
        "q.addEventListener('input',()=>{let n=0;const v=q.value.trim().toLowerCase();"
        "for(const el of items){const show=!v||el.textContent.toLowerCase().includes(v);"
        "el.hidden=!show;if(show)n++;}out.value=n+' / '+items.length;});"
        "</script></html>"
    )
    return head + "".join(articles) + tail


def generate_review(
    manifest: Manifest,
    manifest_path: Path,
    *,
    output_dir: Path,
    original_dir: str | None,
    localized_dir: str | None,
) -> tuple[dict[str, Any] | None, list[str]]:
    errors: list[str] = []
    notes: list[str] = []
    manifest_dir = manifest_path.resolve().parent
    original_root = resolve_root(original_dir, manifest.sources.get("original"), manifest_dir)
    localized_root = resolve_root(localized_dir, manifest.sources.get("localized"), manifest_dir)
    if any(e.original is not None for e in manifest.entries):
        if original_root is None:
            errors.append("original source directory is not configured (set sources.original or --original-dir)")
        elif not original_root.is_dir():
            errors.append(f"original source directory not found: {original_root}")
    if localized_root is not None and not localized_root.is_dir():
        errors.append(f"localized source directory not found: {localized_root}")
        localized_root = None
    elif localized_root is None and any(
        e.localized_explicit and e.localized is not None for e in manifest.entries
    ):
        errors.append(
            "localized sources are declared but localized source directory is not configured "
            "(set sources.localized or --localized-dir)"
        )
    if localized_root is None and any(e.localized is not None for e in manifest.entries):
        notes.append("localized sources skipped: no localized source directory configured")
    if errors:
        return None, sorted(set(errors), key=errors.index)

    sheet_cache: dict[tuple[Any, ...], Image.Image] = {}
    rendered_items: list[dict[str, Any]] = []
    for entry in manifest.entries:
        images: dict[str, Image.Image] = {}
        for role_name, spec, root in (
            ("original", entry.original, original_root),
            ("localized", entry.localized, localized_root),
        ):
            if spec is None or root is None:
                continue
            rel_source = spec.sheet if spec.kind == "cell" else spec.file
            assert rel_source is not None
            source_path = root.joinpath(*rel_source.split("/"))
            if not source_path.is_file():
                errors.append(f"{entry.label} [{role_name}]: source file missing: {rel_source}")
                continue
            try:
                images[role_name] = load_source_image(spec, root, sheet_cache)
            except Exception as exc:  # noqa: BLE001
                errors.append(f"{entry.label} [{role_name}]: failed to read {rel_source}: {exc}")
        if not images:
            errors.append(f"{entry.label}: no readable source image for review")
            continue
        pair = make_pair_image(images.get("original"), images.get("localized"), entry.category)
        crops = {role_name: png_bytes(image) for role_name, image in images.items()}
        rendered_items.append(
            {
                "entry": entry,
                "images": images,
                "crops": crops,
                "pair": pair,
                "files": [],
            }
        )

    if errors:
        return None, errors

    output_dir = output_dir.resolve()
    if output_dir.exists() and not output_dir.is_dir():
        return None, [f"review output is not a directory: {output_dir}"]
    crops_dir = output_dir / "crops"
    pairs_dir = output_dir / "pairs"
    crops_dir.mkdir(parents=True, exist_ok=True)
    pairs_dir.mkdir(parents=True, exist_ok=True)

    written_images: list[Path] = []
    items_for_html: list[dict[str, Any]] = []
    for item in rendered_items:
        entry: Entry = item["entry"]
        for role_name, data in item["crops"].items():
            path = crops_dir / f"{entry.id}_{role_name}.png"
            path.write_bytes(data)
            written_images.append(path)
        pair_path = pairs_dir / f"{entry.id}.png"
        pair_path.write_bytes(item["pair"])
        written_images.append(pair_path)
        items_for_html.append(
            {
                "entry": entry,
                "original": item["images"].get("original"),
                "localized": item["images"].get("localized"),
            }
        )

    for path in written_images:
        with Image.open(path) as check:
            check.load()

    html_path = output_dir / "review.html"
    html_path.write_text(render_review_html(manifest, items_for_html), encoding="utf-8")
    summary = {
        "output": str(output_dir),
        "html": str(html_path),
        "items": len(rendered_items),
        "images": len(written_images),
        "notes": notes,
    }
    return summary, []


def print_errors(errors: list[str]) -> None:
    if not errors:
        return
    print(f"ERRORS ({len(errors)}):")
    for error in errors:
        print(f"  - {error}")


def load_manifest_json(path: Path) -> tuple[Any | None, str | None]:
    try:
        return json.loads(path.read_text(encoding="utf-8")), None
    except Exception as exc:  # noqa: BLE001
        return None, f"cannot read manifest {path}: {exc}"


def command_validate(args: argparse.Namespace) -> int:
    manifest_path = Path(args.manifest).resolve()
    data, load_error = load_manifest_json(manifest_path)
    if load_error:
        print_errors([load_error])
        return 1
    card_imports = Path(args.card_imports).resolve() if args.require_targets and args.card_imports else None
    manifest, errors, warnings = validate_manifest(
        data,
        require_targets=args.require_targets,
        card_imports_path=card_imports,
    )
    counts = {
        "cards": sum(1 for e in manifest.entries if e.category == "cards"),
        "panels": sum(1 for e in manifest.entries if e.category == "panels"),
        "accessories": sum(1 for e in manifest.entries if e.category == "accessories"),
    }
    result = {
        "command": "validate",
        "manifest": str(manifest_path),
        "entries": counts,
        "total": len(manifest.entries),
        "errors": errors,
        "warnings": warnings,
    }
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        if errors:
            print(f"INVALID: {len(manifest.entries)} entries ({counts['cards']} cards, {counts['panels']} panels, {counts['accessories']} accessories)")
        else:
            print(f"VALID: {len(manifest.entries)} entries ({counts['cards']} cards, {counts['panels']} panels, {counts['accessories']} accessories)")
        print_errors(errors)
    return 1 if errors else 0


def prepare_plan(args: argparse.Namespace, *, require_targets: bool) -> tuple[Plan | None, Path, int]:
    manifest_path = Path(args.manifest).resolve()
    data, load_error = load_manifest_json(manifest_path)
    if load_error:
        print_errors([load_error])
        return None, manifest_path, 1
    card_imports = Path(args.card_imports).resolve() if require_targets and args.card_imports else None
    manifest, errors, warnings = validate_manifest(
        data,
        require_targets=require_targets,
        card_imports_path=card_imports,
    )
    if errors:
        print_errors(errors)
        return None, manifest_path, 1
    if warnings:
        for warning in warnings:
            print(f"WARNING: {warning}")
    image_database = Path(args.image_database).expanduser().resolve()
    plan = build_plan(
        manifest,
        manifest_path,
        role=args.role,
        original_dir=args.original_dir,
        localized_dir=args.localized_dir,
        image_database=image_database,
        fallback_original=args.fallback_original or manifest.fallback_to_original,
    )
    return plan, manifest_path, 0


def command_preflight(args: argparse.Namespace) -> int:
    plan, manifest_path, status = prepare_plan(args, require_targets=True)
    if plan is None:
        return status
    data = plan_to_dict(plan, manifest_path)
    if args.json:
        print(json.dumps(data, ensure_ascii=False, indent=2))
    else:
        summary = data["summary"]
        print(
            f"PREFLIGHT: {summary['actions']} actions "
            f"(create {summary['create']}, replace {summary['replace']}), "
            f"skipped {summary['skipped']}, errors {summary['errors']}"
        )
        for action in data["actions"]:
            source = action["source"]
            source_text = (
                f"{source['sheet']} {source['grid']} ({source['col']},{source['row']})"
                if source["kind"] == "cell"
                else source["file"]
            )
            fallback = " [fallback original]" if action["fallback"] else ""
            print(
                f"  [{action['role']}] {action['category']:11s} {action['id']:24s} "
                f"{action['action']:7s} -> {action['target']} ({action['outputSize']}){fallback} <- {source_text}"
            )
        if data["skipped"]:
            print(f"SKIPPED ({len(data['skipped'])}):")
            for item in data["skipped"]:
                print(f"  - {item['category']} {item['id']} [{item['role']}]: {item['reason']}")
        for note in data["notes"]:
            print(f"NOTE: {note}")
        print_errors(plan.errors)
        if not plan.errors:
            print("Preflight only: no backup or image-database files were written.")
    return 1 if plan.errors else 0


def command_import(args: argparse.Namespace) -> int:
    if not args.apply:
        print("Import requires explicit --apply after running preflight; no files were modified.")
        return 2
    plan, manifest_path, status = prepare_plan(args, require_targets=True)
    if plan is None:
        return status
    image_database = Path(args.image_database).expanduser().resolve()
    report, errors = execute_import(
        plan,
        manifest_path,
        image_database=image_database,
        backup_dir=args.backup_dir,
    )
    if errors or report is None:
        print_errors(errors)
        return 1
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        summary = report["summary"]
        print(
            f"IMPORTED: {summary['total']} actions "
            f"(create {summary['created']}, replace {summary['replaced']}, "
            f"identical {summary['identical']}), skipped {summary['skipped']}, "
            f"fallback {summary['fallback']}"
        )
        for entry in report["entries"]:
            print(f"  [{entry['action']:9s}] {entry['category']:11s} {entry['id']:24s} -> {entry['target']}")
        print(f"Backup: {report['backupDirectory']}")
        print(f"Import manifest: {report['importManifest']}")
        print("Next: cd aeons-end-ui && npm run generate:images")
    return 0


def command_review(args: argparse.Namespace) -> int:
    manifest_path = Path(args.manifest).resolve()
    data, load_error = load_manifest_json(manifest_path)
    if load_error:
        print_errors([load_error])
        return 1
    manifest, errors, _warnings = validate_manifest(data, require_targets=False)
    if errors:
        print_errors(errors)
        return 1
    summary, errors = generate_review(
        manifest,
        manifest_path,
        output_dir=Path(args.output),
        original_dir=args.original_dir,
        localized_dir=args.localized_dir,
    )
    if errors or summary is None:
        print_errors(errors)
        return 1
    print(f"REVIEW: {summary['items']} items, {summary['images']} images decoded")
    print(f"HTML: {summary['html']}")
    for note in summary["notes"]:
        print(f"NOTE: {note}")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="import_season_pack.py",
        description="Manifest-driven season asset importer with preflight, backup and review output.",
    )
    subparsers = parser.add_subparsers(dest="command", required=True)

    def add_source_args(sub: argparse.ArgumentParser) -> None:
        sub.add_argument("manifest", help="season manifest JSON")
        sub.add_argument("--original-dir", help="directory for original source files (overrides manifest sources.original)")
        sub.add_argument("--localized-dir", help="directory for localized source files (overrides manifest sources.localized)")

    validate_parser = subparsers.add_parser("validate", help="validate manifest structure without touching files")
    validate_parser.add_argument("manifest", help="season manifest JSON")
    validate_parser.add_argument("--require-targets", action="store_true", help="require every entry to have a resolvable target")
    validate_parser.add_argument("--card-imports", default=str(DEFAULT_CARD_IMPORTS), help="generated-image-imports.ts for resolving missing card targets")
    validate_parser.add_argument("--json", action="store_true", help="print JSON output")
    validate_parser.set_defaults(func=command_validate)

    preflight_parser = subparsers.add_parser("preflight", help="validate sources and plan without writing files")
    add_source_args(preflight_parser)
    preflight_parser.add_argument("--role", choices=("original", "localized", "both"), default="both")
    preflight_parser.add_argument("--image-database", default=str(DEFAULT_IMAGE_DATABASE))
    preflight_parser.add_argument("--card-imports", default=str(DEFAULT_CARD_IMPORTS))
    preflight_parser.add_argument("--fallback-original", action="store_true", help="use original source when localized source is absent")
    preflight_parser.add_argument("--json", action="store_true", help="print JSON output")
    preflight_parser.set_defaults(func=command_preflight)

    import_parser = subparsers.add_parser("import", help="backup and import assets; requires --apply")
    add_source_args(import_parser)
    import_parser.add_argument("--role", choices=("original", "localized", "both"), default="both")
    import_parser.add_argument("--image-database", default=str(DEFAULT_IMAGE_DATABASE))
    import_parser.add_argument("--card-imports", default=str(DEFAULT_CARD_IMPORTS))
    import_parser.add_argument("--fallback-original", action="store_true", help="use original source when localized source is absent")
    import_parser.add_argument("--backup-dir", help="explicit backup directory (must not exist or be empty)")
    import_parser.add_argument("--apply", action="store_true", help="confirm writing files and backup")
    import_parser.add_argument("--json", action="store_true", help="print JSON output")
    import_parser.set_defaults(func=command_import)

    review_parser = subparsers.add_parser("review", help="generate side-by-side review HTML and crop images")
    add_source_args(review_parser)
    review_parser.add_argument("--output", required=True, help="output directory for review.html, crops/ and pairs/")
    review_parser.set_defaults(func=command_review)

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
