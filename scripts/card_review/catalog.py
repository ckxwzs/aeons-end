"""Read-only card catalog with Chinese/English artwork evidence."""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
from pathlib import Path

_ENGINE_SCRIPT = r"""
const data = require(process.argv[1]);
const cards = new Map();
const put = (id, card) => {
  if (card) cards.set(id, card);
};
for (const [id, card] of Object.entries(data.INITIAL_CARDS || {})) put(id, card);
for (const [id, card] of Object.entries(data.ALL_MARKET_CARDS || {})) put(id, card);
for (const ids of Object.values(data.MAGE_UNIQUE_CARDS || {})) {
  for (const id of ids) put(id, typeof data.getCard === 'function' ? data.getCard(id) : undefined);
}
for (const [id, card] of Object.entries(data.ALL_NEMESIS_CARDS || {})) put(id, card);

const owner = {};
const setOwner = (id, value) => {
  if (id && cards.has(id) && !(id in owner)) owner[id] = value;
};
for (const [mage, ids] of Object.entries(data.MAGE_UNIQUE_CARDS || {})) {
  for (const id of ids) setOwner(id, mage);
}

const nemeses = data.NEMESES || {};
const matchesSet = (set, def) => {
  if (!set || !def) return false;
  const waveMatch = /^wave(\d+)_/.exec(set);
  if (waveMatch && typeof def.wave === 'number' && Number(waveMatch[1]) !== def.wave) return false;
  let rest = waveMatch ? set.slice(waveMatch[0].length) : set;
  if (rest.endsWith('_corruption')) rest = rest.slice(0, -'_corruption'.length);
  const type = def.type;
  if (!type) return false;
  return rest === type || rest.startsWith(type + '_') || rest.endsWith('_' + type)
    || rest.includes('_' + type + '_') || type.startsWith(rest + '_');
};

const nemesisCards = Object.values(data.ALL_NEMESIS_CARDS || {});
const marketCards = Object.values(data.ALL_MARKET_CARDS || {});
for (const [key, def] of Object.entries(nemeses)) {
  const type = def.type || key;
  for (const tier of [1, 2, 3]) {
    for (const id of (def.uniqueCardIdsByTier || {})[tier] || []) setOwner(id, type);
  }
  for (const id of def.strikeCardIds || []) setOwner(id, type);
  for (const card of nemesisCards) {
    if (matchesSet(card.set, { type, wave: def.wave })) setOwner(card.id, type);
  }
}
for (const card of [...nemesisCards, ...marketCards]) {
  if (card.setupOnlyNemesisSupplyFor) setOwner(card.id, card.setupOnlyNemesisSupplyFor);
}

const poolIds = new Set([...nemesisCards.map(card => card.id), ...marketCards.map(card => card.id)]);
for (const [key, def] of Object.entries(nemeses)) {
  const type = def.type || key;
  const builders = [def.specificDeckBuilder, def.corruptionDeckBuilder];
  for (const builder of builders) {
    if (typeof builder !== 'function') continue;
    try {
      for (const id of builder(() => 0)) if (poolIds.has(id)) setOwner(id, type);
    } catch {}
  }
  if (typeof def.specificDiscardBuilder === 'function') {
    try {
      for (const id of def.specificDiscardBuilder()) if (poolIds.has(id)) setOwner(id, type);
    } catch {}
  }
}

const result = [...cards.values()].map(card => ({
  id: card.id,
  name: card.name,
  type: card.type,
  set: card.set,
  tier: typeof card.tier === 'number' ? card.tier : null,
  owner: owner[card.id] || '',
}));
process.stdout.write(JSON.stringify(result));
"""


def _extract_object_body(source: str, const_name: str) -> str:
    match = re.search(rf"(?:export\s+)?const\s+{re.escape(const_name)}\b", source)
    if not match:
        return ""
    start = source.find("{", match.end())
    if start < 0:
        return ""
    depth = 0
    quote = ""
    escaped = False
    for index in range(start, len(source)):
        char = source[index]
        if quote:
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == quote:
                quote = ""
            continue
        if char in ("'", '"'):
            quote = char
        elif char == "{":
            depth += 1
        elif char == "}":
            depth -= 1
            if depth == 0:
                return source[start + 1:index]
    return ""


def _parse_quoted(token: str) -> str | None:
    value = token.strip()
    if value.startswith('"'):
        try:
            parsed = json.loads(value)
        except json.JSONDecodeError:
            return None
        return parsed if isinstance(parsed, str) else None
    if len(value) >= 2 and value.startswith("'") and value.endswith("'"):
        return value[1:-1]
    return None


def _parse_image_imports(generated_file: Path) -> dict[str, Path]:
    source = generated_file.read_text(encoding="utf-8")
    imports: dict[str, Path] = {}
    for line in source.splitlines():
        match = re.match(r"^import\s+(\w+)\s+from\s+(.+)$", line)
        if not match:
            continue
        specifier = _parse_quoted(match.group(2))
        if specifier:
            imports[match.group(1)] = (generated_file.parent / specifier).resolve()
    body = _extract_object_body(source, "CARD_IMAGE_IMPORTS")
    result: dict[str, Path] = {}
    for card_id, import_name in re.findall(
        r"^\s*([a-z0-9_]+):\s*(image\d+)\s*,?\s*$", body, re.MULTILINE
    ):
        image_path = imports.get(import_name)
        if image_path is not None:
            result[card_id] = image_path
    return result


def _parse_card_names_zh(display_file: Path) -> dict[str, str]:
    body = _extract_object_body(display_file.read_text(encoding="utf-8"), "cardNamesZh")
    names: dict[str, str] = {}
    for card_id, _, value in re.findall(
        r"^\s*([a-z0-9_]+):\s*(['\"])(.*?)\2\s*,?\s*$", body, re.MULTILINE
    ):
        names[card_id] = value
    return names


def _load_engine_cards(project: Path) -> list[dict]:
    node = shutil.which("node")
    if not node:
        raise RuntimeError("Node.js is required to read aeons-end-engine/dist/data.js")
    dist_data = (project / "aeons-end-engine" / "dist" / "data.js").resolve()
    if not dist_data.is_file():
        raise FileNotFoundError(dist_data)
    process = subprocess.run(
        [node, "-e", _ENGINE_SCRIPT, str(dist_data)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
    )
    if process.returncode != 0:
        raise RuntimeError(f"Failed to read engine data: {process.stderr.strip()}")
    return json.loads(process.stdout)


def _read_mapping_ids(mapping_file: Path) -> set[str]:
    if not mapping_file.is_file():
        return set()
    payload = json.loads(mapping_file.read_text(encoding="utf-8"))
    cards = payload.get("cards", []) if isinstance(payload, dict) else []
    ids: set[str] = set()
    for entry in cards:
        if not isinstance(entry, dict):
            continue
        card_id = entry.get("id") or entry.get("web_id")
        if isinstance(card_id, str) and card_id:
            ids.add(card_id)
    return ids


def _path_key(path: Path) -> str:
    return os.path.normcase(str(path.resolve()))


def _scan_backups(project: Path, image_to_card: dict[str, str]) -> dict[str, list[tuple[str, Path]]]:
    backup_root = project / "image-database" / ".backup"
    result: dict[str, list[tuple[str, Path]]] = {}
    if not backup_root.is_dir():
        return result
    image_db = project / "image-database"
    for backup_dir in sorted((entry for entry in backup_root.iterdir() if entry.is_dir()), key=lambda p: p.name):
        for file_path in backup_dir.rglob("*"):
            if not file_path.is_file():
                continue
            relative = file_path.relative_to(backup_dir)
            target = (image_db / relative).resolve()
            card_id = image_to_card.get(_path_key(target))
            if card_id:
                result.setdefault(card_id, []).append((backup_dir.name, file_path.resolve()))
    for entries in result.values():
        entries.sort(key=lambda item: item[0])
    return result


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _read_review_hashes(project: Path) -> dict[str, str]:
    review_file = project / "image-database" / ".card-review-zh.json"
    if not review_file.is_file():
        return {}
    payload = json.loads(review_file.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        return {}
    return {
        str(card_id): value.strip().lower()
        for card_id, value in payload.items()
        if isinstance(value, str)
    }


def _english_image(project: Path, card_id: str, backups: list[tuple[str, Path]]) -> str:
    crop = project.parent / "research" / "audit" / "s1-card-images" / "crops" / f"{card_id}_en.png"
    if crop.is_file():
        return str(crop.resolve())
    for _, backup_path in backups:
        if backup_path.is_file():
            return str(backup_path.resolve())
    return ""


def build_catalog(project: Path) -> list[dict]:
    project = Path(project).resolve()
    generated_file = project / "aeons-end-ui" / "src" / "generated-image-imports.ts"
    display_file = project / "aeons-end-ui" / "src" / "i18n" / "display.ts"

    engine_cards = _load_engine_cards(project)
    image_imports = _parse_image_imports(generated_file)
    card_names_zh = _parse_card_names_zh(display_file)
    image_to_card = {_path_key(path): card_id for card_id, path in image_imports.items()}
    backups = _scan_backups(project, image_to_card)
    static_zh_ids = _read_mapping_ids(project / "scripts" / "tts-patch-mapping.json")
    static_zh_ids |= _read_mapping_ids(project / "scripts" / "s1-patch-mapping.json")
    review_hashes = _read_review_hashes(project)

    catalog: list[dict] = []
    for card in sorted(engine_cards, key=lambda item: item["id"]):
        card_id = card["id"]
        image_path = image_imports.get(card_id)
        image_abs = str(image_path.resolve()) if image_path else ""
        image_exists = bool(image_path and image_path.is_file())
        card_backups = backups.get(card_id, [])

        changed_backup = None
        if image_exists and card_backups:
            current_hash = _sha256(image_path)
            for _, backup_path in card_backups:
                if backup_path.is_file() and _sha256(backup_path) != current_hash:
                    changed_backup = backup_path
                    break

        if card_id in review_hashes:
            expected = review_hashes[card_id]
            if image_exists and _sha256(image_path) == expected:
                status = "zh"
            else:
                status = "unknown"
        elif card_id in static_zh_ids:
            status = "zh" if changed_backup is not None else "unknown"
        elif image_exists and not card_backups:
            status = "en"
        else:
            status = "unknown"

        if status == "zh":
            english = _english_image(project, card_id, card_backups)
        elif status == "en":
            english = image_abs
        else:
            english = _english_image(project, card_id, card_backups)

        catalog.append({
            "id": card_id,
            "en": card.get("name") or "",
            "zh": card_names_zh.get(card_id, "").strip(),
            "type": card.get("type") or "",
            "set": card.get("set") or "",
            "tier": card.get("tier"),
            "owner": card.get("owner") or "",
            "image": image_abs,
            "english": english,
            "hasZhImage": status == "zh",
            "imageStatus": status,
        })
    return catalog
