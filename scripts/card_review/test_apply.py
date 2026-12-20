#!/usr/bin/env python3
"""Isolated tests for scripts/card_review/apply.py.

Run: python -X utf8 scripts/card_review/test_apply.py
Every test uses a temporary project/draft copy; the real repository, Git and
release directories are never written. apply.py is copied next to a stub
catalog.py so the documented sibling-catalog interface is exercised.
"""

from __future__ import annotations

import contextlib
import hashlib
import importlib.util
import io
import itertools
import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

from PIL import Image

SCRIPT_DIR = Path(__file__).resolve().parent
APPLY_SOURCE = SCRIPT_DIR / "apply.py"
COUNTER = itertools.count()

DISPLAY_TEMPLATE = """import { getCard } from '@engine/data'

const cardNamesZh: Record<string, string> = {
  absorb: '吸收',
  empty: '原有',
  orp: '旧甲',
  yud: '旧乙',
  zeta: '泽塔',
}

export function displayCardName(cardId: string, locale = 'zh'): string {
  const fallback = getCard(cardId).name
  return locale === 'zh' ? cardNamesZh[cardId] ?? fallback : fallback
}
"""

CATALOG_STUB = """import json
from pathlib import Path


def build_catalog(project):
    return json.loads(Path(__file__).with_name("catalog_data.json").read_text(encoding="utf-8"))
"""


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def image_bytes(color: tuple[int, int, int], size: tuple[int, int] = (143, 200), fmt: str = "JPEG") -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", size, color).save(buffer, format=fmt)
    return buffer.getvalue()


class Harness:
    def __init__(self) -> None:
        self._temp = tempfile.TemporaryDirectory()
        self.root = Path(self._temp.name)
        self.project = self.root / "project"
        self.drafts = self.root / "card-review"
        self.drafts.mkdir(parents=True)
        self.tool_dir = self.root / "tool" / "card_review"
        self.tool_dir.mkdir(parents=True)
        shutil.copy2(APPLY_SOURCE, self.tool_dir / "apply.py")
        (self.tool_dir / "catalog.py").write_text(CATALOG_STUB, encoding="utf-8")
        self.set_catalog([])

        display = self.project / "aeons-end-ui/src/i18n/display.ts"
        display.parent.mkdir(parents=True)
        display.write_text(DISPLAY_TEMPLATE, encoding="utf-8")
        self.display = display

        self.cards_dir = self.project / "image-database/cards"
        self.targets: dict[str, Path] = {}
        for card_id, color in (
            ("absorb", (20, 40, 60)),
            ("empty", (21, 41, 61)),
            ("orp", (22, 42, 62)),
            ("yud", (23, 43, 63)),
            ("zeta", (24, 44, 64)),
        ):
            path = self.cards_dir / "wave1/gems" / f"{card_id}.jpg"
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(image_bytes(color))
            self.targets[card_id] = path

        self.tool = self.load_tool()

    def cleanup(self) -> None:
        self._temp.cleanup()

    def load_tool(self):
        name = f"card_review_apply_test_{next(COUNTER)}"
        spec = importlib.util.spec_from_file_location(name, self.tool_dir / "apply.py")
        assert spec is not None and spec.loader is not None
        module = importlib.util.module_from_spec(spec)
        sys.modules[name] = module
        spec.loader.exec_module(module)
        return module

    def catalog_item(self, card_id: str, **overrides) -> dict:
        target = self.targets.get(card_id)
        item = {
            "id": card_id,
            "en": card_id.title(),
            "zh": "",
            "type": "gem",
            "set": "wave1",
            "tier": 1,
            "owner": None,
            "image": str(target) if target is not None else "",
            "english": None,
            "hasZhImage": False,
            "imageStatus": "english",
        }
        item.update(overrides)
        return item

    def set_catalog(self, items: list[dict]) -> None:
        (self.tool_dir / "catalog_data.json").write_text(
            json.dumps(items, ensure_ascii=False, indent=2), encoding="utf-8"
        )

    def add_draft_image(
        self,
        card_id: str,
        color: tuple[int, int, int],
        *,
        ext: str = ".jpg",
        size: tuple[int, int] = (143, 200),
        fmt: str = "JPEG",
        name_override: str | None = None,
    ) -> tuple[str, str, bytes]:
        data = image_bytes(color, size=size, fmt=fmt)
        digest = sha256_bytes(data)
        name = name_override if name_override is not None else f"{card_id}-{digest}{ext}"
        (self.drafts / name).write_bytes(data)
        return name, digest, data

    def write_draft(
        self,
        card_id: str,
        *,
        name: str = "",
        confirmed=True,
        note: str = "",
        image: str = "",
        base_zh: str = "",
        base_sha: str = "",
        filename: str | None = None,
    ) -> Path:
        payload = {
            "id": card_id,
            "name": name,
            "note": note,
            "confirmed": confirmed,
            "image": image,
            "baseZh": base_zh,
            "baseImageSha256": base_sha,
        }
        path = self.drafts / (filename or f"{card_id}.json")
        path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        return path

    def run(self, *extra: str) -> tuple[int, str]:
        return run_main(self.tool, ["--project", str(self.project), *extra])

    def backup_dirs(self) -> list[Path]:
        base = self.project / "image-database/.backup"
        return sorted(base.glob("card-review-*")) if base.exists() else []

    def snapshot(self) -> dict[str, bytes]:
        result = {}
        for path in self.project.rglob("*"):
            if path.is_file():
                result[path.relative_to(self.project).as_posix()] = path.read_bytes()
        return result


def run_main(tool, argv: list[str]) -> tuple[int, str]:
    buffer = io.StringIO()
    with contextlib.redirect_stdout(buffer), contextlib.redirect_stderr(buffer):
        code = tool.main(argv)
    return code, buffer.getvalue()


class PreviewTests(unittest.TestCase):
    def setUp(self) -> None:
        self.h = Harness()

    def tearDown(self) -> None:
        self.h.cleanup()

    def test_preview_writes_nothing_and_ignores_unconfirmed_and_notes(self) -> None:
        self.h.set_catalog(
            [
                self.h.catalog_item("absorb"),
                self.h.catalog_item("empty"),
                self.h.catalog_item("zeta"),
            ]
        )
        self.h.write_draft(
            "absorb", name="汲取", note="SECRET_NOTE", base_zh="吸收"
        )
        self.h.write_draft(
            "zeta", confirmed=False, name="不应出现", note="HIDDEN_NOTE"
        )
        self.h.write_draft("empty", confirmed="true", name="不应出现2")
        before_project = self.h.snapshot()
        before_drafts = {
            p.name: p.read_bytes() for p in self.h.drafts.iterdir() if p.is_file()
        }

        code, output = self.h.run()

        self.assertEqual(code, 0, output)
        self.assertIn("Preview only", output)
        self.assertIn("汲取", output)
        self.assertNotIn("SECRET_NOTE", output)
        self.assertNotIn("HIDDEN_NOTE", output)
        self.assertNotIn("不应出现", output)
        self.assertEqual(self.h.snapshot(), before_project)
        self.assertEqual(
            {p.name: p.read_bytes() for p in self.h.drafts.iterdir() if p.is_file()},
            before_drafts,
        )
        self.assertFalse((self.h.project / "image-database/.card-review-zh.json").exists())
        self.assertEqual(self.h.backup_dirs(), [])


class NameApplyTests(unittest.TestCase):
    def setUp(self) -> None:
        self.h = Harness()

    def tearDown(self) -> None:
        self.h.cleanup()

    def test_apply_names_escapes_table_values_and_keeps_empty_names(self) -> None:
        self.h.set_catalog(
            [
                self.h.catalog_item("absorb"),
                self.h.catalog_item("empty"),
                self.h.catalog_item("new_card"),
                self.h.catalog_item("zeta"),
            ]
        )
        tricky = "奥'布\\莱\n恩"
        self.h.write_draft("absorb", name=tricky, note="IGNORED")
        self.h.write_draft("new_card", name="新牌")
        self.h.write_draft("empty", name="", base_zh="原有")
        self.h.write_draft("zeta", confirmed=False, name="不改")

        code, output = self.h.run("--apply")

        self.assertEqual(code, 0, output)
        display = self.h.display.read_text(encoding="utf-8")
        self.assertIn(r"  absorb: '奥\'布\\莱\n恩',", display)
        self.assertIn("  empty: '原有',", display)
        self.assertIn("  new_card: '新牌',", display)
        self.assertIn("  zeta: '泽塔',", display)
        self.assertNotIn("IGNORED", display)
        self.assertLess(display.index("absorb:"), display.index("empty:"))
        self.assertLess(display.index("empty:"), display.index("new_card:"))
        self.assertLess(display.index("new_card:"), display.index("zeta:"))
        self.assertEqual(display.count("\n  absorb:"), 1)
        self.assertFalse((self.h.project / "image-database/.card-review-zh.json").exists())
        backups = self.h.backup_dirs()
        self.assertEqual(len(backups), 1)
        manifest = json.loads((backups[0] / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["status"], "applied")
        backed = backups[0] / "meta/aeons-end-ui/src/i18n/display.ts"
        self.assertEqual(backed.read_text(encoding="utf-8"), DISPLAY_TEMPLATE)
        self.assertIn("generate:images", output)
        self.assertIn("build", output)
        self.assertIn("release", output)


class ImageApplyTests(unittest.TestCase):
    def setUp(self) -> None:
        self.h = Harness()

    def tearDown(self) -> None:
        self.h.cleanup()

    def test_image_backfill_metadata_backup_traceability_and_idempotence(self) -> None:
        english_path = self.h.cards_dir / "wave1/english/absorb_en.jpg"
        english_path.parent.mkdir(parents=True, exist_ok=True)
        english_bytes = image_bytes((99, 88, 77))
        english_path.write_bytes(english_bytes)
        self.h.set_catalog(
            [
                self.h.catalog_item(
                    "absorb", english=str(english_path), zh="吸收"
                )
            ]
        )
        target = self.h.targets["absorb"]
        original_sha = sha256_bytes(target.read_bytes())
        draft_name, draft_sha, draft_bytes = self.h.add_draft_image("absorb", (200, 10, 10))
        old_version_name = "absorb-" + "0" * 64 + ".jpg"
        (self.h.drafts / old_version_name).write_bytes(image_bytes((1, 2, 3)))
        self.h.write_draft(
            "absorb",
            name="",
            note="IGNORED",
            image=draft_name,
            base_zh="吸收",
            base_sha=original_sha,
        )
        releases = self.h.root / "releases/preview-11"
        releases.mkdir(parents=True)
        (releases / "keep.txt").write_text("release sentinel", encoding="utf-8")

        preview_code, preview_out = self.h.run()
        self.assertEqual(preview_code, 0, preview_out)
        self.assertIn("Preview only", preview_out)
        self.assertEqual(sha256_bytes(target.read_bytes()), original_sha)
        self.assertEqual(self.h.backup_dirs(), [])
        self.assertFalse((self.h.project / "image-database/.card-review-zh.json").exists())

        code, output = self.h.run("--apply")
        self.assertEqual(code, 0, output)
        self.assertEqual(target.read_bytes(), draft_bytes)
        self.assertEqual(sha256_bytes(target.read_bytes()), draft_sha)
        metadata = json.loads(
            (self.h.project / "image-database/.card-review-zh.json").read_text(encoding="utf-8")
        )
        self.assertEqual(metadata, {"absorb": draft_sha})
        display = self.h.display.read_text(encoding="utf-8")
        self.assertIn("  absorb: '吸收',", display)
        self.assertTrue((self.h.drafts / old_version_name).exists())
        self.assertIn("generate:images", output)
        self.assertIn("build", output)
        self.assertIn("release", output)
        self.assertEqual((releases / "keep.txt").read_text(encoding="utf-8"), "release sentinel")

        backups = self.h.backup_dirs()
        self.assertEqual(len(backups), 1)
        manifest = json.loads((backups[0] / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["status"], "applied")
        entry = next(item for item in manifest["entries"] if item["id"] == "absorb")
        self.assertEqual(entry["sha256Before"], original_sha)
        self.assertEqual(entry["sha256After"], draft_sha)
        self.assertEqual(entry["chineseImageSha256"], draft_sha)
        self.assertEqual(entry["englishOriginal"]["sha256"], sha256_bytes(english_bytes))
        backup_original = backups[0] / target.relative_to(self.h.project / "image-database").as_posix()
        self.assertEqual(sha256_bytes(backup_original.read_bytes()), original_sha)
        backup_english = backups[0] / entry["englishOriginal"]["backup"]
        self.assertEqual(backup_english.read_bytes(), english_bytes)

        code2, output2 = self.h.run("--apply")
        self.assertEqual(code2, 0, output2)
        self.assertIn("No changes to apply", output2)
        self.assertEqual(len(self.h.backup_dirs()), 1)
        self.assertEqual(sha256_bytes(target.read_bytes()), draft_sha)
        self.assertEqual(
            json.loads(
                (self.h.project / "image-database/.card-review-zh.json").read_text(
                    encoding="utf-8"
                )
            ),
            {"absorb": draft_sha},
        )

    def test_same_name_different_ids_and_old_versions_stay_separate(self) -> None:
        self.h.set_catalog(
            [
                self.h.catalog_item("orp", en="Bane", zh="旧甲"),
                self.h.catalog_item("yud", en="Bane", zh="旧乙"),
            ]
        )
        orp_before = sha256_bytes(self.h.targets["orp"].read_bytes())
        yud_before = sha256_bytes(self.h.targets["yud"].read_bytes())
        orp_name, orp_sha, _ = self.h.add_draft_image("orp", (150, 10, 10))
        yud_name, yud_sha, _ = self.h.add_draft_image("yud", (10, 150, 10))
        self.h.write_draft(
            "orp", name="同名", image=orp_name, base_zh="旧甲", base_sha=orp_before
        )
        self.h.write_draft(
            "yud", name="同名", image=yud_name, base_zh="旧乙", base_sha=yud_before
        )

        code, output = self.h.run("--apply")

        self.assertEqual(code, 0, output)
        self.assertEqual(sha256_bytes(self.h.targets["orp"].read_bytes()), orp_sha)
        self.assertEqual(sha256_bytes(self.h.targets["yud"].read_bytes()), yud_sha)
        display = self.h.display.read_text(encoding="utf-8")
        self.assertIn("  orp: '同名',", display)
        self.assertIn("  yud: '同名',", display)
        metadata = json.loads(
            (self.h.project / "image-database/.card-review-zh.json").read_text(encoding="utf-8")
        )
        self.assertEqual(metadata, {"orp": orp_sha, "yud": yud_sha})
        backups = self.h.backup_dirs()
        self.assertEqual(len(backups), 1)
        manifest = json.loads((backups[0] / "manifest.json").read_text(encoding="utf-8"))
        image_entries = [item for item in manifest["entries"] if "target" in item]
        self.assertEqual({item["id"] for item in image_entries}, {"orp", "yud"})


class ValidationTests(unittest.TestCase):
    def make_harness(self) -> Harness:
        harness = Harness()
        self.addCleanup(harness.cleanup)
        return harness

    def assert_rejected(self, harness: Harness) -> str:
        before = harness.snapshot()
        code, output = harness.run("--apply")
        self.assertNotEqual(code, 0, output)
        self.assertIn("ERROR:", output)
        self.assertEqual(harness.snapshot(), before)
        self.assertEqual(harness.backup_dirs(), [])
        return output

    def test_rejects_unknown_id_filename_mismatch_target_escape_and_traversal(self) -> None:
        h = self.make_harness()
        h.set_catalog([h.catalog_item("absorb")])
        h.write_draft("ghost", name="幽灵")
        self.assert_rejected(h)

        h = self.make_harness()
        h.set_catalog([h.catalog_item("absorb")])
        h.write_draft("other", name="错位", filename="absorb.json")
        self.assert_rejected(h)

        h = self.make_harness()
        outside = h.root / "outside.jpg"
        outside.write_bytes(image_bytes((5, 5, 5)))
        h.set_catalog([h.catalog_item("absorb", image=str(outside))])
        draft_name, _sha, _ = h.add_draft_image("absorb", (200, 1, 1))
        h.write_draft(
            "absorb",
            image=draft_name,
            base_sha=sha256_bytes(h.targets["absorb"].read_bytes()),
        )
        self.assert_rejected(h)

        h = self.make_harness()
        h.set_catalog([h.catalog_item("absorb"), h.catalog_item("zeta")])
        draft_name, _sha, _ = h.add_draft_image("absorb", (200, 2, 2))
        h.write_draft(
            "absorb",
            image=draft_name,
            base_sha=sha256_bytes(h.targets["absorb"].read_bytes()),
        )
        h.set_catalog(
            [
                h.catalog_item("absorb", image=str(h.targets["absorb"])),
                h.catalog_item("zeta", image=str(h.targets["absorb"])),
            ]
        )
        zeta_name, _zsha, _ = h.add_draft_image("zeta", (200, 3, 3))
        h.write_draft(
            "zeta",
            image=zeta_name,
            base_sha=sha256_bytes(h.targets["absorb"].read_bytes()),
        )
        self.assert_rejected(h)

        h = self.make_harness()
        h.set_catalog([h.catalog_item("absorb")])
        h.write_draft(
            "absorb",
            image="../escape.jpg",
            base_sha=sha256_bytes(h.targets["absorb"].read_bytes()),
        )
        self.assert_rejected(h)

    def test_rejects_hash_drift_format_ratio_and_bad_metadata(self) -> None:
        h = self.make_harness()
        h.set_catalog([h.catalog_item("absorb")])
        data = image_bytes((200, 4, 4))
        bad_name = "absorb-" + "f" * 64 + ".jpg"
        (h.drafts / bad_name).write_bytes(data)
        h.write_draft(
            "absorb",
            image=bad_name,
            base_sha=sha256_bytes(h.targets["absorb"].read_bytes()),
        )
        self.assert_rejected(h)

        h = self.make_harness()
        h.set_catalog([h.catalog_item("absorb")])
        draft_name, _sha, _ = h.add_draft_image("absorb", (200, 5, 5))
        h.write_draft("absorb", image=draft_name, base_sha="a" * 64)
        self.assert_rejected(h)

        h = self.make_harness()
        h.set_catalog([h.catalog_item("absorb")])
        name, _sha, _ = h.add_draft_image("absorb", (200, 6, 6), size=(300, 100))
        h.write_draft(
            "absorb",
            image=name,
            base_sha=sha256_bytes(h.targets["absorb"].read_bytes()),
        )
        self.assert_rejected(h)

        h = self.make_harness()
        h.set_catalog([h.catalog_item("absorb")])
        png_bytes = image_bytes((200, 7, 7), fmt="PNG")
        png_sha = sha256_bytes(png_bytes)
        wrong = "absorb-" + png_sha + ".jpg"
        (h.drafts / wrong).write_bytes(png_bytes)
        h.write_draft(
            "absorb",
            image=wrong,
            base_sha=sha256_bytes(h.targets["absorb"].read_bytes()),
        )
        self.assert_rejected(h)

        h = self.make_harness()
        h.set_catalog([h.catalog_item("absorb")])
        meta = h.project / "image-database/.card-review-zh.json"
        meta.write_text("{not json", encoding="utf-8")
        h.write_draft("absorb", name="汲取")
        self.assert_rejected(h)

    def test_rejects_catalog_duplicate_ids(self) -> None:
        h = self.make_harness()
        h.set_catalog([h.catalog_item("absorb"), h.catalog_item("absorb")])
        h.write_draft("absorb", name="汲取")
        self.assert_rejected(h)


class RollbackTests(unittest.TestCase):
    def test_rollback_restores_display_and_images_on_write_failure(self) -> None:
        h = Harness()
        self.addCleanup(h.cleanup)
        h.set_catalog(
            [
                h.catalog_item("absorb", zh="吸收"),
                h.catalog_item("zeta", zh="泽塔"),
            ]
        )
        for card_id, color in (("absorb", (210, 20, 20)), ("zeta", (20, 210, 20))):
            draft_name, _sha, _ = h.add_draft_image(card_id, color)
            h.write_draft(
                card_id,
                name=f"新{card_id}",
                image=draft_name,
                base_sha=sha256_bytes(h.targets[card_id].read_bytes()),
            )
        display_before = h.display.read_bytes()
        absorb_before = h.targets["absorb"].read_bytes()
        zeta_before = h.targets["zeta"].read_bytes()

        real_write = h.tool.atomic_write
        calls = {"count": 0}

        def flaky_write(path, data):
            calls["count"] += 1
            if calls["count"] == 3:
                raise OSError("simulated write failure")
            return real_write(path, data)

        h.tool.atomic_write = flaky_write

        code, output = h.run("--apply")

        self.assertNotEqual(code, 0, output)
        self.assertIn("Rolled back", output)
        self.assertEqual(h.display.read_bytes(), display_before)
        self.assertEqual(h.targets["absorb"].read_bytes(), absorb_before)
        self.assertEqual(h.targets["zeta"].read_bytes(), zeta_before)
        self.assertFalse((h.project / "image-database/.card-review-zh.json").exists())
        backups = h.backup_dirs()
        self.assertEqual(len(backups), 1)
        manifest = json.loads((backups[0] / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["status"], "rolled_back")
        self.assertIn("simulated write failure", manifest["error"])
        self.assertEqual(manifest["rollbackErrors"], [])


class DefaultPathTests(unittest.TestCase):
    def test_default_draft_directory_is_project_parent_card_review(self) -> None:
        h = Harness()
        self.addCleanup(h.cleanup)
        h.set_catalog([h.catalog_item("absorb")])
        h.write_draft("absorb", name="汲取")
        buffer = io.StringIO()
        with contextlib.redirect_stdout(buffer), contextlib.redirect_stderr(buffer):
            code = h.tool.main(["--project", str(h.project)])
        output = buffer.getvalue()
        self.assertEqual(code, 0, output)
        self.assertIn("汲取", output)
        self.assertIn(str(h.drafts), output)


if __name__ == "__main__":
    unittest.main(verbosity=2)
