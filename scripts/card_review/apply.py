#!/usr/bin/env python3
"""Review-confirmed Chinese card name/image backfill.

Drafts live in one JSON file per card ID under the draft directory
(default: ``<project>.parent/card-review``).  Each draft contains
``{id, name, note, confirmed, image, baseZh, baseImageSha256}``.
Only drafts with ``confirmed === true`` are considered.  ``note`` is ignored.
An empty ``name`` never clears an existing Chinese name.  ``image`` is either
empty or an immutable sibling filename ``<id>-<sha256>.<ext>``.

Without ``--apply`` the script only previews changes and writes nothing.
With ``--apply`` it backs up every affected file (plus a manifest), writes
atomically and rolls back on any failure.  The script never runs builds and
never touches release packages.
"""

from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import os
import re
import shutil
import sys
import tempfile
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any

ID_PATTERN = re.compile(r"^[a-z0-9_]+$")
SHA256_PATTERN = re.compile(r"^[0-9a-f]{64}$")
IMAGE_EXTENSIONS = {
    ".jpg": {"JPEG"},
    ".jpeg": {"JPEG"},
    ".png": {"PNG"},
    ".webp": {"WEBP"},
    ".avif": {"AVIF"},
}
CARD_RATIO_MIN = 0.55
CARD_RATIO_MAX = 0.85
CARD_RATIO_TARGET_TOLERANCE = 0.08
DISPLAY_RELATIVE = Path("aeons-end-ui/src/i18n/display.ts")
METADATA_RELATIVE = Path("image-database/.card-review-zh.json")
CARDS_RELATIVE = Path("image-database/cards")


class ApplyError(Exception):
    """A validation or execution error that should be reported to the user."""


@dataclass
class NameChange:
    id: str
    old: str | None
    new: str


@dataclass
class ImageChange:
    id: str
    draft_path: Path
    draft_name: str
    draft_sha: str
    target_path: Path
    target_rel: str
    before_sha: str
    base_sha: str
    already_applied: bool
    english: Any = None
    english_backup: dict[str, Any] | None = None


@dataclass
class Plan:
    errors: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    name_changes: list[NameChange] = field(default_factory=list)
    image_changes: list[ImageChange] = field(default_factory=list)
    display_path: Path | None = None
    display_old_bytes: bytes | None = None
    display_new_bytes: bytes | None = None
    metadata_path: Path | None = None
    metadata_old_bytes: bytes | None = None
    metadata_new_bytes: bytes | None = None
    metadata_exists: bool = False
    confirmed_drafts: list[dict[str, Any]] = field(default_factory=list)
    catalog_by_id: dict[str, dict[str, Any]] = field(default_factory=dict)


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    return sha256_bytes(path.read_bytes())


def load_catalog_builder(project: Path) -> Any:
    catalog_path = Path(__file__).resolve().with_name("catalog.py")
    if not catalog_path.is_file():
        raise ApplyError(f"catalog.py not found next to apply.py: {catalog_path}")
    module_name = f"_card_review_catalog_{os.getpid()}_{id(project)}"
    spec = importlib.util.spec_from_file_location(module_name, catalog_path)
    if spec is None or spec.loader is None:
        raise ApplyError(f"cannot load catalog module: {catalog_path}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[module_name] = module
    try:
        spec.loader.exec_module(module)
    except Exception as exc:  # noqa: BLE001 - report catalog import failures clearly
        sys.modules.pop(module_name, None)
        raise ApplyError(f"failed to import catalog.py: {exc}") from exc
    builder = getattr(module, "build_catalog", None)
    if not callable(builder):
        raise ApplyError("catalog.py must define build_catalog(project: Path) -> list[dict]")
    return builder


def read_catalog(project: Path) -> dict[str, dict[str, Any]]:
    builder = load_catalog_builder(project)
    try:
        items = builder(project)
    except Exception as exc:  # noqa: BLE001
        raise ApplyError(f"build_catalog failed: {exc}") from exc
    if not isinstance(items, list):
        raise ApplyError("build_catalog must return a list of card dictionaries")
    by_id: dict[str, dict[str, Any]] = {}
    for index, item in enumerate(items):
        if not isinstance(item, dict):
            raise ApplyError(f"catalog item #{index} is not an object")
        card_id = item.get("id")
        if not isinstance(card_id, str) or not ID_PATTERN.match(card_id):
            raise ApplyError(f"catalog item #{index} has invalid id: {card_id!r}")
        if card_id in by_id:
            raise ApplyError(f"catalog contains duplicate id: {card_id}")
        by_id[card_id] = item
    return by_id


def is_within(path: Path, root: Path) -> bool:
    try:
        path.resolve().relative_to(root.resolve())
        return True
    except ValueError:
        return False


def escape_ts_single_quoted(value: str) -> str:
    pieces: list[str] = []
    for ch in value:
        code = ord(ch)
        if ch == "\\":
            pieces.append("\\\\")
        elif ch == "'":
            pieces.append("\\'")
        elif ch == "\n":
            pieces.append("\\n")
        elif ch == "\r":
            pieces.append("\\r")
        elif ch == "\t":
            pieces.append("\\t")
        elif code < 0x20 or code == 0x7F or code in (0x2028, 0x2029):
            pieces.append(f"\\u{code:04x}")
        else:
            pieces.append(ch)
    return "'" + "".join(pieces) + "'"


def decode_ts_string(literal: str, context: str) -> str:
    literal = literal.strip()
    if len(literal) < 2 or literal[0] not in "'\"" or literal[-1] != literal[0]:
        raise ApplyError(f"{context}: expected a quoted string literal")
    quote = literal[0]
    body = literal[1:-1]
    out: list[str] = []
    index = 0
    simple = {
        "n": "\n",
        "r": "\r",
        "t": "\t",
        "b": "\b",
        "f": "\f",
        "v": "\v",
        "0": "\0",
        "\\": "\\",
        "'": "'",
        '"': '"',
        "`": "`",
    }
    while index < len(body):
        ch = body[index]
        if ch == quote:
            raise ApplyError(f"{context}: unescaped quote in string literal")
        if ch in "\n\r":
            raise ApplyError(f"{context}: raw newline in string literal")
        if ch != "\\":
            out.append(ch)
            index += 1
            continue
        index += 1
        if index >= len(body):
            raise ApplyError(f"{context}: trailing backslash in string literal")
        esc = body[index]
        if esc in simple:
            out.append(simple[esc])
            index += 1
        elif esc == "u":
            hex_part = body[index + 1 : index + 5]
            if len(hex_part) != 4 or not re.fullmatch(r"[0-9a-fA-F]{4}", hex_part):
                raise ApplyError(f"{context}: invalid \\u escape")
            out.append(chr(int(hex_part, 16)))
            index += 5
        elif esc == "x":
            hex_part = body[index + 1 : index + 3]
            if len(hex_part) != 2 or not re.fullmatch(r"[0-9a-fA-F]{2}", hex_part):
                raise ApplyError(f"{context}: invalid \\x escape")
            out.append(chr(int(hex_part, 16)))
            index += 3
        elif esc in "\r\n":
            index += 1
            if esc == "\r" and index < len(body) and body[index] == "\n":
                index += 1
        else:
            out.append(esc)
            index += 1
    return "".join(out)


@dataclass
class DisplayTable:
    lines: list[str]
    newline: str
    trailing_newline: bool
    bom: bool
    open_index: int
    close_index: int
    entries: dict[str, tuple[int, str]]


def parse_display(text: str) -> DisplayTable:
    bom = text.startswith("\ufeff")
    if bom:
        text = text[1:]
    newline = "\r\n" if "\r\n" in text else "\n"
    if newline == "\r\n":
        work = text.replace("\r\n", "\n")
    else:
        work = text
    trailing_newline = work.endswith("\n")
    lines = work.split("\n")
    if trailing_newline:
        lines = lines[:-1]

    open_pattern = re.compile(
        r"^\s*(?:export\s+)?const\s+cardNamesZh\s*:\s*Record<\s*string\s*,\s*string\s*>\s*=\s*\{\s*$"
    )
    close_pattern = re.compile(r"^\s*\}\s*;?\s*$")
    open_index = None
    close_index = None
    for index, line in enumerate(lines):
        if open_pattern.match(line):
            if open_index is not None:
                raise ApplyError("display.ts contains more than one cardNamesZh table")
            open_index = index
        elif open_index is not None and close_index is None and close_pattern.match(line):
            close_index = index
            break
    if open_index is None:
        raise ApplyError("display.ts cardNamesZh table not found")
    if close_index is None:
        raise ApplyError("display.ts cardNamesZh table is not closed")

    entries: dict[str, tuple[int, str]] = {}
    entry_pattern = re.compile(r"^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*?)\s*$")
    for index in range(open_index + 1, close_index):
        line = lines[index]
        stripped = line.strip()
        if not stripped or stripped.startswith("//"):
            continue
        match = entry_pattern.match(line)
        if not match:
            raise ApplyError(f"display.ts: unexpected line in cardNamesZh: {line!r}")
        key = match.group(1)
        rest = match.group(2)
        if rest.endswith(","):
            rest = rest[:-1].rstrip()
        decode_ts_string(rest, f"display.ts cardNamesZh[{key}]")
        if key in entries:
            raise ApplyError(f"display.ts cardNamesZh has duplicate key: {key}")
        entries[key] = (index, rest)
    return DisplayTable(
        lines=lines,
        newline=newline,
        trailing_newline=trailing_newline,
        bom=bom,
        open_index=open_index,
        close_index=close_index,
        entries=entries,
    )


def render_display(table: DisplayTable, updates: list[tuple[str, str]]) -> tuple[str, str]:
    """Return (updated full text, old text) for the given key/value updates."""
    lines = list(table.lines)
    entries = dict(table.entries)
    inserted: list[tuple[str, str]] = []
    for key, value in sorted(updates, key=lambda pair: pair[0]):
        literal = escape_ts_single_quoted(value)
        if key in entries:
            line_index, old_literal = entries[key]
            old_value = decode_ts_string(old_literal, f"display.ts cardNamesZh[{key}]")
            if old_value == value:
                continue
            lines[line_index] = f"  {key}: {literal},"
            entries[key] = (line_index, literal)
        else:
            inserted.append((key, literal))

    if inserted:
        existing_by_index = {index: key for key, (index, _literal) in entries.items()}
        sorted_existing = sorted(entries.items(), key=lambda pair: pair[0])
        insertions: dict[int, list[str]] = {}
        for key, literal in inserted:
            anchor = table.close_index
            for existing_key, (line_index, _lit) in sorted_existing:
                if existing_key > key:
                    anchor = line_index
                    break
            else:
                if sorted_existing:
                    anchor = sorted_existing[-1][1][0] + 1
                else:
                    anchor = table.open_index + 1
            insertions.setdefault(anchor, []).append(f"  {key}: {literal},")
        new_lines: list[str] = []
        for index, line in enumerate(lines):
            for new_line in insertions.get(index, []):
                new_lines.append(new_line)
            new_lines.append(line)
        for new_line in insertions.get(len(lines), []):
            new_lines.append(new_line)
        lines = new_lines
        del existing_by_index

    work = table.newline.join(lines)
    if table.trailing_newline:
        work += table.newline
    if table.bom:
        work = "\ufeff" + work
    old_work = table.newline.join(table.lines)
    if table.trailing_newline:
        old_work += table.newline
    if table.bom:
        old_work = "\ufeff" + old_work
    return work, old_work


def validate_image_file(
    path: Path,
    *,
    expected_format_names: set[str] | None,
    target_ratio: float | None,
    label: str,
) -> tuple[str, tuple[int, int]]:
    try:
        from PIL import Image
    except Exception as exc:  # noqa: BLE001
        raise ApplyError("Pillow is required to validate card images") from exc
    try:
        with Image.open(path) as image:
            image.load()
            width, height = image.size
            fmt = (image.format or "").upper()
    except Exception as exc:  # noqa: BLE001
        raise ApplyError(f"{label}: cannot decode image: {exc}") from exc
    if width <= 0 or height <= 0:
        raise ApplyError(f"{label}: image has invalid dimensions")
    if expected_format_names is not None and fmt not in expected_format_names:
        raise ApplyError(
            f"{label}: format {fmt or 'unknown'} does not match extension {path.suffix.lower()}"
        )
    ratio = width / height
    if not (CARD_RATIO_MIN <= ratio <= CARD_RATIO_MAX):
        raise ApplyError(
            f"{label}: aspect ratio {ratio:.3f} is outside card portrait range "
            f"{CARD_RATIO_MIN:.2f}-{CARD_RATIO_MAX:.2f}"
        )
    if target_ratio is not None:
        tolerance = max(CARD_RATIO_TARGET_TOLERANCE * target_ratio, 0.03)
        if abs(ratio - target_ratio) > tolerance:
            raise ApplyError(
                f"{label}: aspect ratio {ratio:.3f} differs from current card ratio "
                f"{target_ratio:.3f}"
            )
    return fmt, (width, height)


def read_target_ratio(target: Path, context: str) -> float:
    try:
        from PIL import Image
    except Exception as exc:  # noqa: BLE001
        raise ApplyError("Pillow is required to validate card images") from exc
    try:
        with Image.open(target) as image:
            width, height = image.size
    except Exception as exc:  # noqa: BLE001
        raise ApplyError(f"{context}: cannot read current target image: {exc}") from exc
    if width <= 0 or height <= 0:
        raise ApplyError(f"{context}: current target image has invalid dimensions")
    return width / height


def load_metadata(path: Path) -> tuple[dict[str, str], bytes | None]:
    if not path.exists():
        return {}, None
    if not path.is_file():
        raise ApplyError(f"metadata path is not a file: {path}")
    try:
        raw = path.read_bytes()
        data = json.loads(raw.decode("utf-8"))
    except Exception as exc:  # noqa: BLE001
        raise ApplyError(f"cannot parse metadata file {path}: {exc}") from exc
    if not isinstance(data, dict):
        raise ApplyError("metadata file must contain a JSON object")
    result: dict[str, str] = {}
    for key, value in data.items():
        if not isinstance(key, str) or not ID_PATTERN.match(key):
            raise ApplyError(f"metadata file has invalid card id: {key!r}")
        if not isinstance(value, str) or not SHA256_PATTERN.match(value.lower()):
            raise ApplyError(f"metadata file has invalid sha256 for {key}")
        result[key] = value.lower()
    return result, raw


def validate_drafts(
    project: Path,
    drafts_dir: Path,
    catalog_by_id: dict[str, dict[str, Any]],
) -> tuple[list[dict[str, Any]], list[str], list[str]]:
    errors: list[str] = []
    notes: list[str] = []
    confirmed: list[dict[str, Any]] = []
    if not drafts_dir.exists():
        raise ApplyError(f"draft directory does not exist: {drafts_dir}")
    if not drafts_dir.is_dir():
        raise ApplyError(f"draft path is not a directory: {drafts_dir}")
    for draft_path in sorted(drafts_dir.glob("*.json")):
        if draft_path.name.startswith("."):
            continue
        card_id = draft_path.stem
        if not ID_PATTERN.match(card_id):
            errors.append(f"{draft_path.name}: invalid draft filename / card id")
            continue
        try:
            data = json.loads(draft_path.read_text(encoding="utf-8"))
        except Exception as exc:  # noqa: BLE001
            errors.append(f"{draft_path.name}: invalid JSON: {exc}")
            continue
        if not isinstance(data, dict):
            errors.append(f"{draft_path.name}: draft must be a JSON object")
            continue
        payload = dict(data)
        if isinstance(payload.get("id"), str):
            if payload["id"] != card_id:
                errors.append(
                    f"{draft_path.name}: id {payload['id']!r} does not match filename"
                )
                continue
            if not ID_PATTERN.match(payload["id"]):
                errors.append(f"{draft_path.name}: invalid id {payload['id']!r}")
                continue
        else:
            errors.append(f"{draft_path.name}: id must be a string")
            continue
        if payload.get("confirmed") is not True:
            notes.append(f"skip {card_id}: confirmed is not true")
            continue
        required = ("id", "name", "note", "confirmed", "image", "baseZh", "baseImageSha256")
        missing = [key for key in required if key not in payload]
        if missing:
            errors.append(f"{draft_path.name}: missing fields: {', '.join(missing)}")
            continue
        if not isinstance(payload["name"], str):
            errors.append(f"{draft_path.name}: name must be a string")
            continue
        if not isinstance(payload["image"], str):
            errors.append(f"{draft_path.name}: image must be a string")
            continue
        if not isinstance(payload["baseZh"], str):
            errors.append(f"{draft_path.name}: baseZh must be a string")
            continue
        if not isinstance(payload["baseImageSha256"], str):
            errors.append(f"{draft_path.name}: baseImageSha256 must be a string")
            continue
        if card_id not in catalog_by_id:
            errors.append(f"{draft_path.name}: id {card_id} is not in the catalog")
            continue
        payload["_path"] = draft_path
        payload["_draft_dir"] = drafts_dir
        confirmed.append(payload)
    return confirmed, errors, notes


def build_plan(project: Path, drafts_dir: Path) -> Plan:
    plan = Plan()
    try:
        catalog_by_id = read_catalog(project)
    except ApplyError as exc:
        plan.errors.append(str(exc))
        return plan
    plan.catalog_by_id = catalog_by_id
    try:
        confirmed, draft_errors, notes = validate_drafts(project, drafts_dir, catalog_by_id)
    except ApplyError as exc:
        plan.errors.append(str(exc))
        return plan
    plan.errors.extend(draft_errors)
    plan.notes.extend(notes)
    plan.confirmed_drafts = confirmed

    display_path = project / DISPLAY_RELATIVE
    if not display_path.is_file():
        plan.errors.append(f"display.ts not found: {display_path}")
        return plan
    plan.display_path = display_path
    try:
        display_text = display_path.read_text(encoding="utf-8")
        display_table = parse_display(display_text)
    except ApplyError as exc:
        plan.errors.append(str(exc))
        return plan
    except Exception as exc:  # noqa: BLE001
        plan.errors.append(f"cannot read display.ts: {exc}")
        return plan
    plan.display_old_bytes = display_path.read_bytes()

    metadata_path = project / METADATA_RELATIVE
    plan.metadata_path = metadata_path
    try:
        metadata, metadata_raw = load_metadata(metadata_path)
        plan.metadata_exists = metadata_path.exists()
    except ApplyError as exc:
        plan.errors.append(str(exc))
        return plan
    plan.metadata_old_bytes = metadata_raw
    metadata_changed = False

    cards_root = project / CARDS_RELATIVE
    display_updates: list[tuple[str, str]] = []
    used_targets: dict[str, str] = {}

    for payload in confirmed:
        card_id = payload["id"]
        draft_path: Path = payload["_path"]
        item = catalog_by_id[card_id]
        name = payload["name"]
        if name.strip() != "":
            existing_line = display_table.entries.get(card_id)
            old_value = None
            if existing_line is not None:
                old_value = decode_ts_string(
                    existing_line[1], f"display.ts cardNamesZh[{card_id}]"
                )
            if old_value != name:
                display_updates.append((card_id, name))
                plan.name_changes.append(NameChange(card_id, old_value, name))
        else:
            plan.notes.append(f"skip {card_id}: empty name does not clear existing value")

        draft_image = payload["image"]
        if draft_image == "":
            continue

        if (
            "/" in draft_image
            or "\\" in draft_image
            or Path(draft_image).name != draft_image
            or draft_image in (".", "..")
        ):
            plan.errors.append(f"{card_id}: image must be a sibling filename: {draft_image!r}")
            continue
        match = re.fullmatch(
            rf"{re.escape(card_id)}-([0-9a-f]{{64}})(\.[A-Za-z0-9]+)", draft_image
        )
        if not match:
            plan.errors.append(
                f"{card_id}: image filename must be {card_id}-<sha256>.<ext>: {draft_image!r}"
            )
            continue
        filename_sha = match.group(1)
        ext = match.group(2).lower()
        if ext not in IMAGE_EXTENSIONS:
            plan.errors.append(f"{card_id}: unsupported image extension: {ext}")
            continue
        draft_image_path = drafts_dir / draft_image
        if draft_image_path.resolve().parent != drafts_dir.resolve():
            plan.errors.append(f"{card_id}: draft image escapes draft directory")
            continue
        if not draft_image_path.is_file():
            plan.errors.append(f"{card_id}: draft image file missing: {draft_image}")
            continue
        try:
            draft_bytes = draft_image_path.read_bytes()
        except Exception as exc:  # noqa: BLE001
            plan.errors.append(f"{card_id}: cannot read draft image: {exc}")
            continue
        actual_draft_sha = sha256_bytes(draft_bytes)
        if actual_draft_sha != filename_sha:
            plan.errors.append(
                f"{card_id}: draft image hash drift (filename {filename_sha}, "
                f"actual {actual_draft_sha})"
            )
            continue

        base_sha = payload["baseImageSha256"].lower()
        if not SHA256_PATTERN.match(base_sha):
            plan.errors.append(f"{card_id}: baseImageSha256 must be 64 hex characters")
            continue

        image_value = item.get("image")
        if not isinstance(image_value, str) or not image_value.strip():
            plan.errors.append(f"{card_id}: catalog item has no image path")
            continue
        image_path = Path(image_value)
        if not image_path.is_absolute():
            plan.errors.append(f"{card_id}: catalog image path must be absolute: {image_value}")
            continue
        target_path = image_path.resolve()
        if not is_within(target_path, cards_root):
            plan.errors.append(
                f"{card_id}: target image is outside image-database/cards: {target_path}"
            )
            continue
        if not is_within(target_path, project):
            plan.errors.append(f"{card_id}: target image is outside project: {target_path}")
            continue
        if not target_path.exists() or not target_path.is_file():
            plan.errors.append(f"{card_id}: target image does not exist: {target_path}")
            continue
        target_ext = target_path.suffix.lower()
        if target_ext not in IMAGE_EXTENSIONS:
            plan.errors.append(f"{card_id}: unsupported target image extension: {target_ext}")
            continue
        if ext != target_ext:
            plan.errors.append(
                f"{card_id}: draft image extension {ext} does not match target {target_ext}"
            )
            continue
        target_key = str(target_path).casefold()
        if target_key in used_targets and used_targets[target_key] != card_id:
            plan.errors.append(
                f"{card_id}: target image is also targeted by {used_targets[target_key]}"
            )
            continue
        used_targets[target_key] = card_id

        try:
            target_ratio = read_target_ratio(target_path, card_id)
            validate_image_file(
                draft_image_path,
                expected_format_names=IMAGE_EXTENSIONS[ext],
                target_ratio=target_ratio,
                label=f"{card_id}: draft image",
            )
        except ApplyError as exc:
            plan.errors.append(str(exc))
            continue

        before_sha = sha256_file(target_path)
        already_applied = before_sha == filename_sha
        if already_applied:
            meta_value = metadata.get(card_id)
            if meta_value is not None and meta_value != filename_sha:
                plan.errors.append(
                    f"{card_id}: metadata hash {meta_value} conflicts with current image "
                    f"{filename_sha}"
                )
                continue
            if meta_value != filename_sha:
                metadata[card_id] = filename_sha
                metadata_changed = True
            plan.notes.append(f"skip {card_id}: image already applied")
        else:
            if before_sha != base_sha:
                plan.errors.append(
                    f"{card_id}: baseImageSha256 drift (draft base {base_sha}, "
                    f"current target {before_sha})"
                )
                continue
            previous_meta = metadata.get(card_id)
            metadata[card_id] = filename_sha
            if previous_meta != filename_sha:
                metadata_changed = True

        plan.image_changes.append(
            ImageChange(
                id=card_id,
                draft_path=draft_image_path.resolve(),
                draft_name=draft_image,
                draft_sha=filename_sha,
                target_path=target_path,
                target_rel=target_path.relative_to(project.resolve()).as_posix(),
                before_sha=before_sha,
                base_sha=base_sha,
                already_applied=already_applied,
                english=item.get("english"),
            )
        )

    if plan.errors:
        return plan

    if display_updates:
        try:
            new_text, old_text = render_display(display_table, display_updates)
        except ApplyError as exc:
            plan.errors.append(str(exc))
            return plan
        if new_text != old_text:
            plan.display_new_bytes = new_text.encode("utf-8")

    if metadata_changed:
        ordered = {key: metadata[key] for key in sorted(metadata)}
        metadata_text = json.dumps(ordered, ensure_ascii=False, indent=2) + "\n"
        new_meta_bytes = metadata_text.encode("utf-8")
        if new_meta_bytes != plan.metadata_old_bytes:
            plan.metadata_new_bytes = new_meta_bytes

    return plan


def backup_english_original(
    backup_dir: Path,
    project: Path,
    change: ImageChange,
    manifest_files: list[dict[str, Any]],
    existing_backups: dict[Path, str],
) -> dict[str, Any]:
    english = change.english
    if isinstance(english, str) and english.strip():
        english_path = Path(english)
        if not english_path.is_absolute():
            candidate = (project / english_path).resolve()
            english_path = candidate if candidate.exists() else english_path
        if english_path.is_file():
            resolved = english_path.resolve()
            data = resolved.read_bytes()
            digest = sha256_bytes(data)
            if resolved in existing_backups:
                rel = (
                    resolved.relative_to(project.resolve()).as_posix()
                    if is_within(resolved, project.resolve())
                    else str(resolved)
                )
                return {
                    "path": rel,
                    "sha256": digest,
                    "backup": existing_backups[resolved],
                }
            if is_within(resolved, project.resolve()):
                rel = resolved.relative_to(project.resolve()).as_posix()
                backup_rel = f"english-originals/{change.id}{resolved.suffix.lower()}"
                destination = backup_dir / backup_rel
                destination.parent.mkdir(parents=True, exist_ok=True)
                destination.write_bytes(data)
                if sha256_file(destination) != digest:
                    raise ApplyError(f"{change.id}: English original backup verification failed")
                manifest_files.append(
                    {
                        "path": rel,
                        "backup": backup_rel,
                        "sha256Before": digest,
                        "bytes": len(data),
                        "role": "english-original",
                    }
                )
                return {"path": rel, "sha256": digest, "backup": backup_rel}
            return {"reference": str(resolved), "sha256": digest}
        return {"reference": english}
    if english is not None:
        return {"reference": english}
    return {}


def choose_backup_dir(project: Path) -> Path:
    base = project / "image-database" / ".backup"
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    candidate = base / f"card-review-{stamp}"
    suffix = 2
    while candidate.exists():
        candidate = base / f"card-review-{stamp}-{suffix}"
        suffix += 1
    return candidate


def atomic_write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temp_name = tempfile.mkstemp(
        prefix=f".{path.name}.", suffix=".tmp", dir=str(path.parent)
    )
    temp_path = Path(temp_name)
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp_path, path)
    finally:
        if temp_path.exists():
            try:
                temp_path.unlink()
            except OSError:
                pass


def write_manifest(path: Path, manifest: dict[str, Any]) -> None:
    payload = (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    atomic_write(path, payload)


def report_plan(project: Path, drafts_dir: Path, plan: Plan) -> None:
    print(f"Project: {project}")
    print(f"Drafts: {drafts_dir}")
    for change in plan.name_changes:
        old_display = change.old if change.old is not None else "<none>"
        print(f"[apply] {change.id}: name {old_display!r} -> {change.new!r}")
    for change in plan.image_changes:
        if change.already_applied:
            print(f"[skip] {change.id}: image already applied ({change.draft_sha})")
        else:
            print(
                f"[apply] {change.id}: image {change.target_rel} "
                f"{change.before_sha[:12]} -> {change.draft_sha[:12]}"
            )
    if plan.metadata_new_bytes is not None:
        print(f"[apply] {METADATA_RELATIVE.as_posix()} updated")
    for note in plan.notes:
        print(f"[note] {note}")


def preview_plan(project: Path, drafts_dir: Path, plan: Plan) -> int:
    if plan.errors:
        for error in plan.errors:
            print(f"ERROR: {error}")
        print("Preview failed: no files were written.")
        return 1
    report_plan(project, drafts_dir, plan)
    print("Preview only: no files were written. Re-run with --apply to write.")
    return 0


def execute_plan(project: Path, drafts_dir: Path, plan: Plan) -> int:
    if plan.errors:
        for error in plan.errors:
            print(f"ERROR: {error}")
        print("Apply failed: no files were written.")
        return 1

    report_plan(project, drafts_dir, plan)

    file_changes: list[tuple[Path, bytes, bytes | None]] = []
    if plan.display_new_bytes is not None and plan.display_path is not None:
        file_changes.append(
            (plan.display_path, plan.display_new_bytes, plan.display_old_bytes)
        )
    for change in plan.image_changes:
        if change.already_applied:
            continue
        data = change.draft_path.read_bytes()
        if sha256_bytes(data) != change.draft_sha:
            print(f"ERROR: {change.id}: draft image changed during planning")
            print("Apply failed: no files were written.")
            return 1
        if sha256_file(change.target_path) != change.before_sha:
            print(f"ERROR: {change.id}: target image changed during planning")
            print("Apply failed: no files were written.")
            return 1
        file_changes.append((change.target_path, data, None))
    if plan.metadata_new_bytes is not None and plan.metadata_path is not None:
        file_changes.append(
            (plan.metadata_path, plan.metadata_new_bytes, plan.metadata_old_bytes)
        )

    if not file_changes:
        print("No changes to apply.")
        return 0

    backup_dir = choose_backup_dir(project)
    backup_dir.mkdir(parents=True, exist_ok=False)
    backup_files: list[dict[str, Any]] = []
    originals: dict[Path, bytes | None] = {}
    existing_backups: dict[Path, str] = {}
    image_database = (project / "image-database").resolve()

    try:
        for path, _new_data, old_data in file_changes:
            if old_data is None and not path.exists():
                originals[path] = None
                continue
            if old_data is None:
                old_data = path.read_bytes()
            originals[path] = old_data
            resolved = path.resolve()
            rel = resolved.relative_to(project.resolve()).as_posix()
            if is_within(resolved, image_database):
                backup_rel = resolved.relative_to(image_database).as_posix()
            else:
                backup_rel = f"meta/{rel}"
            destination = backup_dir / backup_rel
            destination.parent.mkdir(parents=True, exist_ok=True)
            destination.write_bytes(old_data)
            if sha256_file(destination) != sha256_bytes(old_data):
                raise ApplyError(f"backup verification failed for {rel}")
            existing_backups[resolved] = backup_rel
            backup_files.append(
                {
                    "path": rel,
                    "backup": backup_rel,
                    "sha256Before": sha256_bytes(old_data),
                    "bytes": len(old_data),
                    "role": "target",
                }
            )

        for change in plan.image_changes:
            if change.already_applied:
                continue
            change.english_backup = backup_english_original(
                backup_dir, project, change, backup_files, existing_backups
            )
    except Exception as exc:  # noqa: BLE001
        shutil.rmtree(backup_dir, ignore_errors=True)
        print(f"ERROR: backup failed: {exc}")
        print("Backup failed before writes: no project files were modified.")
        return 1

    entries: list[dict[str, Any]] = []
    for change in plan.image_changes:
        entries.append(
            {
                "id": change.id,
                "target": change.target_rel if not change.already_applied else None,
                "sourceDraftImage": change.draft_name,
                "sha256Before": change.before_sha,
                "sha256After": change.draft_sha,
                "chineseImageSha256": change.draft_sha,
                "baseImageSha256": change.base_sha,
                "alreadyApplied": change.already_applied,
                "englishOriginal": change.english_backup or {},
            }
        )
    for change in plan.name_changes:
        entries.append(
            {
                "id": change.id,
                "nameBefore": change.old,
                "nameAfter": change.new,
            }
        )

    created_at = datetime.now().astimezone().isoformat(timespec="seconds")
    manifest: dict[str, Any] = {
        "schemaVersion": 1,
        "kind": "card-review-zh-backup",
        "createdAt": created_at,
        "project": str(project.resolve()),
        "drafts": str(drafts_dir.resolve()),
        "backupDirectory": str(backup_dir.resolve()),
        "status": "prepared",
        "files": backup_files,
        "entries": entries,
    }
    manifest_path = backup_dir / "manifest.json"
    write_manifest(manifest_path, manifest)

    written: list[Path] = []
    try:
        for path, new_data, _old_data in file_changes:
            expected = sha256_bytes(new_data)
            written.append(path)
            atomic_write(path, new_data)
            if not path.is_file() or sha256_file(path) != expected:
                raise ApplyError(f"written file hash mismatch: {path}")
    except Exception as exc:  # noqa: BLE001
        rollback_errors: list[str] = []
        for path in reversed(written):
            original = originals.get(path)
            try:
                if original is None:
                    if path.exists():
                        path.unlink()
                    if path.exists():
                        raise ApplyError(f"could not remove new file {path}")
                else:
                    atomic_write(path, original)
                    if sha256_file(path) != sha256_bytes(original):
                        raise ApplyError(f"rollback hash mismatch for {path}")
            except Exception as rollback_exc:  # noqa: BLE001
                rollback_errors.append(f"{path}: {rollback_exc}")
        manifest["status"] = "rolled_back"
        manifest["error"] = str(exc)
        manifest["rollbackErrors"] = rollback_errors
        manifest["rolledBackAt"] = datetime.now().astimezone().isoformat(timespec="seconds")
        try:
            write_manifest(manifest_path, manifest)
        except Exception as manifest_exc:  # noqa: BLE001
            rollback_errors.append(f"manifest update failed: {manifest_exc}")
        print(f"ERROR: apply failed: {exc}")
        if rollback_errors:
            print("ERROR: rollback incomplete:")
            for item in rollback_errors:
                print(f"  {item}")
        else:
            print("Rolled back all modified files to their original contents.")
        print(f"Backup retained at: {backup_dir}")
        return 1

    manifest["status"] = "applied"
    manifest["completedAt"] = datetime.now().astimezone().isoformat(timespec="seconds")
    write_manifest(manifest_path, manifest)

    print(f"Applied {len(file_changes)} file change(s).")
    print(f"Backup: {backup_dir}")
    print("Next steps (run manually; this script never runs them):")
    print("  1. npm --prefix aeons-end-ui run generate:images")
    print("  2. npm --prefix aeons-end-ui run build")
    print("  3. Create a new release/package directory. Do not overwrite existing releases.")
    return 0


def default_project() -> Path:
    return Path(__file__).resolve().parents[2]


def parse_args(argv: list[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Preview or apply confirmed Chinese card names/images from review drafts."
    )
    parser.add_argument(
        "--project",
        type=Path,
        default=None,
        help="Project root (default: inferred from scripts/card_review/apply.py)",
    )
    parser.add_argument(
        "--drafts",
        type=Path,
        default=None,
        help="Draft directory (default: <project>.parent/card-review)",
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Write changes with backup; without this flag only preview",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    project = (args.project if args.project is not None else default_project()).resolve()
    if not project.is_dir():
        print(f"ERROR: project directory not found: {project}")
        return 1
    drafts_dir = (
        args.drafts.resolve() if args.drafts is not None else (project.parent / "card-review").resolve()
    )
    plan = build_plan(project, drafts_dir)

    if not args.apply:
        return preview_plan(project, drafts_dir, plan)

    return execute_plan(project, drafts_dir, plan)


if __name__ == "__main__":
    raise SystemExit(main())
