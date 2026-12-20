#!/usr/bin/env python3
"""Isolated tests for scripts/import_season_pack.py.

Run: python -X utf8 scripts/test_import_season_pack.py
All image/database fixtures are created in temporary directories; the known
scripts/s1-patch-mapping.json manifest is only read.
"""

from __future__ import annotations

import contextlib
import hashlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path

from PIL import Image

SCRIPT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPT_DIR))
import import_season_pack as tool  # noqa: E402


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def make_sheet(path: Path, cols: int, rows: int, color: tuple[int, int, int], cell_w: int = 40, cell_h: int = 50) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    image = Image.new("RGB", (cols * cell_w, rows * cell_h), (0, 0, 0))
    for col in range(cols):
        for row in range(rows):
            shade = 20 + col * 23 + row * 41
            fill = tuple(min(255, max(0, channel + shade % 60)) for channel in color)
            box = Image.new("RGB", (cell_w, cell_h), fill)
            image.paste(box, (col * cell_w, row * cell_h))
    image.save(path)


def make_color_sheet(path: Path, cols: int, rows: int, colors: dict[tuple[int, int], tuple[int, int, int]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    width, height = cols * 40, rows * 50
    image = Image.new("RGB", (width, height), (0, 0, 0))
    for (col, row), color in colors.items():
        x0, x1 = round(col * width / cols), round((col + 1) * width / cols)
        y0, y1 = round(row * height / rows), round((row + 1) * height / rows)
        image.paste(Image.new("RGB", (x1 - x0, y1 - y0), color), (x0, y0))
    image.save(path)


def write_manifest(path: Path, data: dict) -> Path:
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    return path


def run_cli(argv: list[str]) -> tuple[int, str]:
    buffer = io.StringIO()
    with contextlib.redirect_stdout(buffer), contextlib.redirect_stderr(buffer):
        code = tool.main([str(item) for item in argv])
    return code, buffer.getvalue()


def assert_color_close(test: unittest.TestCase, pixel: tuple[int, ...], expected: tuple[int, int, int], tolerance: int = 25) -> None:
    for actual, wanted in zip(pixel[:3], expected):
        test.assertLessEqual(abs(actual - wanted), tolerance, f"{pixel} != {expected}")


class KnownManifestTests(unittest.TestCase):
    def test_known_59_card_manifest_is_valid_read_only(self) -> None:
        manifest_path = SCRIPT_DIR / "s1-patch-mapping.json"
        before_hash = sha256_file(manifest_path)
        data = json.loads(manifest_path.read_text(encoding="utf-8"))
        self.assertEqual(len(data["cards"]), 59)

        manifest, errors, _warnings = tool.validate_manifest(data, require_targets=False)
        self.assertEqual(errors, [])
        self.assertEqual(len(manifest.entries), 59)
        self.assertEqual({entry.category for entry in manifest.entries}, {"cards"})
        self.assertEqual(len({entry.id for entry in manifest.entries}), 59)

        imports_path = tool.DEFAULT_CARD_IMPORTS
        self.assertTrue(imports_path.is_file())
        manifest_with_targets, target_errors, _ = tool.validate_manifest(
            data,
            require_targets=True,
            card_imports_path=imports_path,
        )
        self.assertEqual(target_errors, [])
        targets = [entry.target for entry in manifest_with_targets.entries]
        self.assertEqual(len(targets), 59)
        self.assertEqual(len(set(targets)), 59)
        for target in targets:
            self.assertIsNotNone(target)
            self.assertTrue(target.startswith("cards/"), target)
            self.assertNotIn("..", target.split("/"))

        code, output = run_cli(["validate", str(manifest_path), "--require-targets", "--json"])
        self.assertEqual(code, 0, output)
        result = json.loads(output)
        self.assertEqual(result["total"], 59)
        self.assertEqual(result["errors"], [])
        self.assertEqual(sha256_file(manifest_path), before_hash)


class ValidationTests(unittest.TestCase):
    def base_manifest(self) -> dict:
        return {
            "schemaVersion": 1,
            "sources": {"original": "sources/original"},
            "cards": [
                {
                    "id": "good_card",
                    "name": "Good Card",
                    "target": "cards/wave2/gems/Good Card.jpg",
                    "original": {"sheet": "sheet.png", "grid": "2x2", "col": 1, "row": 0},
                }
            ],
        }

    def errors_for(self, data: dict, require_targets: bool = True) -> list[str]:
        _manifest, errors, _warnings = tool.validate_manifest(data, require_targets=require_targets)
        return errors

    def test_valid_minimal_manifest(self) -> None:
        self.assertEqual(self.errors_for(self.base_manifest()), [])

    def test_duplicate_id_target_and_cell(self) -> None:
        data = self.base_manifest()
        data["cards"].append(
            {
                "id": "good_card",
                "name": "Duplicate ID",
                "target": "cards/wave2/gems/Other.jpg",
                "original": {"sheet": "sheet.png", "grid": "2x2", "col": 0, "row": 0},
            }
        )
        errors = self.errors_for(data)
        self.assertTrue(any("duplicate id 'good_card'" in error for error in errors), errors)

        data = self.base_manifest()
        data["cards"].append(
            {
                "id": "other_card",
                "name": "Duplicate Target",
                "target": "cards/wave2/gems/Good Card.jpg",
                "original": {"sheet": "sheet.png", "grid": "2x2", "col": 0, "row": 0},
            }
        )
        errors = self.errors_for(data)
        self.assertTrue(any("duplicate target" in error for error in errors), errors)

        data = self.base_manifest()
        data["cards"].append(
            {
                "id": "other_card",
                "name": "Duplicate Cell",
                "target": "cards/wave2/gems/Other.jpg",
                "original": {"sheet": "sheet.png", "grid": "2x2", "col": 1, "row": 0},
            }
        )
        errors = self.errors_for(data)
        self.assertTrue(any("duplicate source cell" in error for error in errors), errors)

    def test_out_of_bounds_and_invalid_grid(self) -> None:
        for cell in (
            {"sheet": "sheet.png", "grid": "2x2", "col": 2, "row": 0},
            {"sheet": "sheet.png", "grid": "2x2", "col": 0, "row": -1},
            {"sheet": "sheet.png", "grid": "2x2", "col": True, "row": 0},
            {"sheet": "sheet.png", "grid": "2by2", "col": 0, "row": 0},
            {"sheet": "sheet.png", "grid": "0x2", "col": 0, "row": 0},
            {"sheet": "sheet.png", "grid": "2x2", "col": 0, "row": 0, "width": 0},
        ):
            data = self.base_manifest()
            data["cards"][0]["original"] = cell
            errors = self.errors_for(data)
            self.assertTrue(errors, f"expected errors for {cell}")
            self.assertTrue(
                any("out of bounds" in e or "invalid grid" in e or "col" in e or "row" in e or "width" in e for e in errors),
                errors,
            )

    def test_path_safety_and_id_rules(self) -> None:
        bad_targets = [
            "../escape.jpg",
            "/absolute.jpg",
            "C:/absolute.jpg",
            "cards\\wave2\\x.jpg",
            "cards/wave2/..%2f/x.jpg/../x.jpg",
            ".backup/old.jpg",
            "cards/wave2/file.txt",
        ]
        for target in bad_targets:
            data = self.base_manifest()
            data["cards"][0]["target"] = target
            self.assertTrue(self.errors_for(data), target)

        data = self.base_manifest()
        data["cards"][0]["original"]["sheet"] = "../sheet.png"
        self.assertTrue(any("escapes its root" in e or "relative" in e for e in self.errors_for(data)))

        data = self.base_manifest()
        data["cards"][0]["id"] = "Bad ID"
        self.assertTrue(any("invalid id" in e for e in self.errors_for(data)))

        data = self.base_manifest()
        data["sources"]["original"] = "D:/old-machine/pack"
        self.assertTrue(any("must be relative" in e for e in self.errors_for(data)))

        data = self.base_manifest()
        del data["cards"][0]["target"]
        self.assertTrue(any("target is required" in e for e in self.errors_for(data, require_targets=True)))
        self.assertEqual(self.errors_for(data, require_targets=False), [])

    def test_duplicate_ids_across_categories(self) -> None:
        data = self.base_manifest()
        data["panels"] = [
            {
                "id": "good_card",
                "name": "Panel Clash",
                "target": "cards/wave2/mages/Panel.jpg",
                "original": "panel.png",
            }
        ]
        self.assertTrue(any("duplicate id" in e for e in self.errors_for(data)))


class ImportTests(unittest.TestCase):
    def test_preflight_then_original_import_with_manifest(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            make_color_sheet(
                root / "sources/original/sheet.png",
                2,
                2,
                {(1, 0): (200, 30, 40)},
            )
            manifest = write_manifest(
                root / "manifest.json",
                {
                    "schemaVersion": 1,
                    "season": "test-season",
                    "sources": {"original": "sources/original"},
                    "defaults": {"width": 100, "jpegQuality": 95},
                    "cards": [
                        {
                            "id": "new_card",
                            "name": "New Card",
                            "target": "cards/wave2/gems/New Card.jpg",
                            "original": {"sheet": "sheet.png", "grid": "2x2", "col": 1, "row": 0},
                        }
                    ],
                },
            )
            db = root / "image-database"

            code, output = run_cli(
                ["preflight", str(manifest), "--role", "original", "--image-database", str(db)]
            )
            self.assertEqual(code, 0, output)
            self.assertIn("PREFLIGHT: 1 actions", output)
            self.assertIn("create", output)
            self.assertFalse(db.exists(), "preflight must not create image-database or backups")

            code, output = run_cli(
                ["import", str(manifest), "--role", "original", "--image-database", str(db)]
            )
            self.assertEqual(code, 2, output)
            self.assertFalse((db / "cards/wave2/gems/New Card.jpg").exists())

            code, output = run_cli(
                [
                    "import",
                    str(manifest),
                    "--role",
                    "original",
                    "--image-database",
                    str(db),
                    "--apply",
                    "--json",
                ]
            )
            self.assertEqual(code, 0, output)
            report = json.loads(output)
            self.assertEqual(report["summary"]["created"], 1)
            self.assertEqual(report["summary"]["backedUpFiles"], 0)
            target = db / "cards/wave2/gems/New Card.jpg"
            self.assertTrue(target.is_file())
            with Image.open(target) as image:
                self.assertEqual(image.size, (100, 125))
                assert_color_close(self, image.getpixel((50, 60)), (200, 30, 40))
            self.assertEqual(
                report["entries"][0]["sha256After"],
                hashlib.sha256(target.read_bytes()).hexdigest(),
            )
            backup_dir = Path(report["backupDirectory"])
            self.assertTrue((backup_dir / "manifest.json").is_file())
            import_manifest = json.loads((backup_dir / "import-manifest.json").read_text(encoding="utf-8"))
            self.assertEqual(import_manifest["kind"], "season-import-manifest")
            self.assertEqual(import_manifest["summary"]["created"], 1)
            self.assertEqual(import_manifest["entries"][0]["action"], "create")
            self.assertEqual(import_manifest["entries"][0]["target"], "cards/wave2/gems/New Card.jpg")
            backup_manifest = json.loads((backup_dir / "manifest.json").read_text(encoding="utf-8"))
            self.assertEqual(backup_manifest["kind"], "season-import-backup")

    def test_localized_replace_backup_and_idempotent_rerun(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            make_color_sheet(
                root / "sources/localized/sheet.png",
                2,
                2,
                {(0, 1): (30, 180, 60)},
            )
            db = root / "image-database"
            target = db / "cards/wave2/gems/Existing.png"
            target.parent.mkdir(parents=True, exist_ok=True)
            original_image = Image.new("RGB", (80, 120), (40, 70, 190))
            original_image.save(target, "PNG")
            original_bytes = target.read_bytes()
            manifest = write_manifest(
                root / "manifest.json",
                {
                    "schemaVersion": 1,
                    "sources": {"localized": "sources/localized"},
                    "cards": [
                        {
                            "id": "existing_card",
                            "name": "Existing Card",
                            "target": "cards/wave2/gems/Existing.png",
                            "localized": {"sheet": "sheet.png", "grid": "2x2", "col": 0, "row": 1},
                        }
                    ],
                },
            )

            code, output = run_cli(
                ["preflight", str(manifest), "--role", "localized", "--image-database", str(db)]
            )
            self.assertEqual(code, 0, output)
            self.assertIn("replace", output)
            self.assertEqual(target.read_bytes(), original_bytes)
            self.assertFalse((db / ".backup").exists())

            code, output = run_cli(
                [
                    "import",
                    str(manifest),
                    "--role",
                    "localized",
                    "--image-database",
                    str(db),
                    "--apply",
                    "--json",
                ]
            )
            self.assertEqual(code, 0, output)
            report = json.loads(output)
            self.assertEqual(report["summary"]["replaced"], 1)
            self.assertEqual(report["summary"]["backedUpFiles"], 1)
            with Image.open(target) as image:
                self.assertEqual(image.size, (80, 120))
                self.assertEqual(image.format, "PNG")
                assert_color_close(self, image.getpixel((40, 60)), (30, 180, 60))
            new_bytes = target.read_bytes()
            self.assertNotEqual(new_bytes, original_bytes)
            backup_dir = Path(report["backupDirectory"])
            backup_file = backup_dir / "cards/wave2/gems/Existing.png"
            self.assertEqual(backup_file.read_bytes(), original_bytes)
            backup_manifest = json.loads((backup_dir / "manifest.json").read_text(encoding="utf-8"))
            self.assertEqual(len(backup_manifest["entries"]), 1)
            self.assertEqual(backup_manifest["entries"][0]["sha256Before"], hashlib.sha256(original_bytes).hexdigest())
            import_manifest = json.loads((backup_dir / "import-manifest.json").read_text(encoding="utf-8"))
            entry = import_manifest["entries"][0]
            self.assertEqual(entry["action"], "replace")
            self.assertEqual(entry["sha256Before"], hashlib.sha256(original_bytes).hexdigest())
            self.assertEqual(entry["sha256After"], hashlib.sha256(new_bytes).hexdigest())
            self.assertEqual(entry["backup"], "cards/wave2/gems/Existing.png")

            code, output = run_cli(
                [
                    "import",
                    str(manifest),
                    "--role",
                    "localized",
                    "--image-database",
                    str(db),
                    "--apply",
                    "--json",
                ]
            )
            self.assertEqual(code, 0, output)
            rerun = json.loads(output)
            self.assertEqual(rerun["summary"]["identical"], 1)
            self.assertEqual(rerun["summary"]["replaced"], 0)
            self.assertEqual(rerun["summary"]["backedUpFiles"], 0)
            self.assertEqual(target.read_bytes(), new_bytes)
            self.assertNotEqual(rerun["backupDirectory"], report["backupDirectory"])
            self.assertEqual(backup_file.read_bytes(), original_bytes)

    def test_both_roles_fallback_and_png_alpha(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            original_dir = root / "sources/original"
            localized_dir = root / "sources/localized"
            original_dir.mkdir(parents=True)
            localized_dir.mkdir(parents=True)

            panel_en = Image.new("RGB", (30, 40), (200, 40, 40))
            panel_en.save(original_dir / "panel_en.png")
            panel_zh = Image.new("RGB", (30, 40), (40, 200, 40))
            panel_zh.save(localized_dir / "panel_zh.png")

            token = Image.new("RGBA", (24, 24), (0, 0, 0, 0))
            for x in range(6, 18):
                for y in range(6, 18):
                    token.putpixel((x, y), (180, 90, 20, 255))
            token.save(original_dir / "token.png")
            track = Image.new("RGB", (50, 20), (80, 90, 100))
            track.save(original_dir / "track.png")

            manifest = write_manifest(
                root / "manifest.json",
                {
                    "schemaVersion": 1,
                    "sources": {"original": "sources/original", "localized": "sources/localized"},
                    "defaults": {"width": 60, "jpegQuality": 92},
                    "fallbackToOriginal": True,
                    "panels": [
                        {
                            "id": "mage_front",
                            "name": "Mage Front",
                            "target": "cards/wave2/mages/Mage Front.jpg",
                            "original": "panel_en.png",
                            "localized": "panel_zh.png",
                        }
                    ],
                    "accessories": [
                        {
                            "id": "token",
                            "name": "Token",
                            "target": "common images/test/token.png",
                            "original": "token.png",
                            "localized": None,
                        },
                        {
                            "id": "track",
                            "name": "Track",
                            "target": "common images/test/track.png",
                            "original": "track.png",
                            "localized": None,
                        },
                    ],
                },
            )
            db = root / "image-database"
            code, output = run_cli(
                [
                    "import",
                    str(manifest),
                    "--role",
                    "both",
                    "--image-database",
                    str(db),
                    "--apply",
                    "--json",
                ]
            )
            self.assertEqual(code, 0, output)
            report = json.loads(output)
            panel_target = db / "cards/wave2/mages/Mage Front.jpg"
            with Image.open(panel_target) as image:
                self.assertEqual(image.size, (60, 80))
                assert_color_close(self, image.getpixel((30, 40)), (40, 200, 40))
            panel_actions = [entry for entry in report["entries"] if entry["id"] == "mage_front"]
            self.assertEqual([entry["role"] for entry in panel_actions], ["original", "localized"])
            self.assertEqual([entry["action"] for entry in panel_actions], ["create", "replace"])

            token_target = db / "common images/test/token.png"
            with Image.open(token_target) as image:
                self.assertEqual(image.mode, "RGBA")
                self.assertEqual(image.getpixel((0, 0))[3], 0)
                self.assertEqual(image.getpixel((30, 30))[3], 255)
            token_actions = [entry for entry in report["entries"] if entry["id"] == "token"]
            fallback_actions = [entry for entry in token_actions if entry["fallback"]]
            self.assertEqual(len(fallback_actions), 1)
            self.assertEqual(fallback_actions[0]["sourceRole"], "original")
            self.assertEqual(fallback_actions[0]["role"], "localized")
            self.assertEqual(report["summary"]["fallback"], 2)

            track_target = db / "common images/test/track.png"
            with Image.open(track_target) as image:
                self.assertEqual(image.size, (60, 24))
                assert_color_close(self, image.getpixel((30, 12)), (80, 90, 100))

    def test_localized_skip_without_fallback_and_explicit_backup_dir(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            original_dir = root / "sources/original"
            localized_dir = root / "sources/localized"
            original_dir.mkdir(parents=True)
            localized_dir.mkdir(parents=True)
            Image.new("RGB", (20, 20), (10, 20, 30)).save(original_dir / "en.png")
            Image.new("RGB", (20, 20), (40, 50, 60)).save(localized_dir / "zh.png")
            manifest = write_manifest(
                root / "manifest.json",
                {
                    "schemaVersion": 1,
                    "sources": {"original": "sources/original", "localized": "sources/localized"},
                    "accessories": [
                        {
                            "id": "only_en",
                            "target": "common images/test/only_en.png",
                            "original": "en.png",
                            "localized": None,
                        },
                        {
                            "id": "with_zh",
                            "target": "common images/test/with_zh.png",
                            "original": "en.png",
                            "localized": "zh.png",
                        },
                    ],
                },
            )
            db = root / "image-database"
            backup_dir = root / "explicit-backup"
            code, output = run_cli(
                [
                    "import",
                    str(manifest),
                    "--role",
                    "localized",
                    "--image-database",
                    str(db),
                    "--backup-dir",
                    str(backup_dir),
                    "--apply",
                    "--json",
                ]
            )
            self.assertEqual(code, 0, output)
            report = json.loads(output)
            self.assertEqual(report["backupDirectory"], str(backup_dir.resolve()))
            self.assertEqual(report["summary"]["skipped"], 1)
            self.assertTrue((backup_dir / "manifest.json").is_file())
            self.assertTrue((backup_dir / "import-manifest.json").is_file())
            self.assertFalse((db / "common images/test/only_en.png").exists())
            self.assertTrue((db / "common images/test/with_zh.png").is_file())

            previous_target = db / "common images/test/with_zh.png"
            Image.new("RGB", (20, 20), (200, 200, 0)).save(previous_target)
            code, output = run_cli(
                [
                    "import",
                    str(manifest),
                    "--role",
                    "localized",
                    "--image-database",
                    str(db),
                    "--backup-dir",
                    str(backup_dir),
                    "--apply",
                ]
            )
            self.assertEqual(code, 1, output)
            self.assertIn("not empty", output)
            with Image.open(previous_target) as image:
                assert_color_close(self, image.getpixel((10, 10)), (200, 200, 0))


class ReviewAndResolutionTests(unittest.TestCase):
    def test_review_generation_writes_html_and_decodable_images(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            original_dir = root / "pack/original"
            localized_dir = root / "pack/localized"
            original_dir.mkdir(parents=True)
            localized_dir.mkdir(parents=True)
            make_color_sheet(
                original_dir / "sheet.png",
                2,
                1,
                {(0, 0): (220, 60, 60), (1, 0): (60, 60, 220)},
            )
            make_color_sheet(
                localized_dir / "sheet.png",
                2,
                1,
                {(0, 0): (60, 220, 60), (1, 0): (220, 220, 60)},
            )
            Image.new("RGB", (40, 50), (120, 40, 160)).save(original_dir / "panel.png")
            Image.new("RGB", (40, 50), (40, 160, 120)).save(localized_dir / "panel.png")
            Image.new("RGBA", (30, 30), (10, 100, 200, 255)).save(original_dir / "token.png")
            manifest = write_manifest(
                root / "manifest.json",
                {
                    "schemaVersion": 1,
                    "title": "测试对照 <页>",
                    "description": "测试说明",
                    "sources": {"original": "pack/original", "localized": "pack/localized"},
                    "cards": [
                        {
                            "id": "card_one",
                            "name": "Card One",
                            "target": "cards/wave2/gems/Card One.jpg",
                            "original": {"sheet": "sheet.png", "grid": "2x1", "col": 0, "row": 0},
                            "localized": {"sheet": "sheet.png", "grid": "2x1", "col": 0, "row": 0},
                            "notes": "<script>alert(1)</script>",
                        },
                        {
                            "id": "card_two",
                            "name": "Card Two",
                            "target": "cards/wave2/gems/Card Two.jpg",
                            "original": {"sheet": "sheet.png", "grid": "2x1", "col": 1, "row": 0},
                        },
                    ],
                    "panels": [
                        {
                            "id": "panel_one",
                            "name": "Panel One",
                            "target": "cards/wave2/mages/Panel.jpg",
                            "original": "panel.png",
                            "localized": "panel.png",
                        }
                    ],
                    "accessories": [
                        {
                            "id": "token_one",
                            "name": "Token One",
                            "target": "common images/test/token.png",
                            "original": "token.png",
                        }
                    ],
                },
            )
            output_dir = root / "review-out"
            code, output = run_cli(
                ["review", str(manifest), "--output", str(output_dir)]
            )
            self.assertEqual(code, 0, output)
            self.assertIn("4 items", output)
            html_path = output_dir / "review.html"
            self.assertTrue(html_path.is_file())
            page = html_path.read_text(encoding="utf-8")
            self.assertIn("测试对照 &lt;页&gt;", page)
            self.assertIn("card_one", page)
            self.assertIn("card_two", page)
            self.assertIn("panel_one", page)
            self.assertIn("token_one", page)
            self.assertIn("&lt;script&gt;alert(1)&lt;/script&gt;", page)
            self.assertNotIn("<script>alert(1)</script>", page)
            self.assertIn("无汉化源", page)
            for item_id in ("card_one", "card_two", "panel_one", "token_one"):
                pair = output_dir / "pairs" / f"{item_id}.png"
                self.assertTrue(pair.is_file(), pair)
                with Image.open(pair) as image:
                    image.load()
            for crop in (
                "crops/card_one_original.png",
                "crops/card_one_localized.png",
                "crops/card_two_original.png",
                "crops/panel_one_original.png",
                "crops/panel_one_localized.png",
                "crops/token_one_original.png",
            ):
                path = output_dir / crop
                self.assertTrue(path.is_file(), path)
                with Image.open(path) as image:
                    image.load()
            self.assertFalse((output_dir / "crops/card_two_localized.png").exists())
            self.assertFalse((output_dir / "crops/token_one_localized.png").exists())

    def test_review_missing_source_fails_before_writing(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            manifest = write_manifest(
                root / "manifest.json",
                {
                    "schemaVersion": 1,
                    "sources": {"original": "missing"},
                    "cards": [
                        {
                            "id": "card_one",
                            "target": "cards/wave2/gems/Card One.jpg",
                            "original": {"sheet": "sheet.png", "grid": "1x1", "col": 0, "row": 0},
                        }
                    ],
                },
            )
            output_dir = root / "review-out"
            code, output = run_cli(["review", str(manifest), "--output", str(output_dir)])
            self.assertEqual(code, 1, output)
            self.assertIn("not found", output)
            self.assertFalse(output_dir.exists())

    def test_legacy_card_target_resolution_from_generated_imports(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            make_color_sheet(
                root / "pack/original/sheet.png",
                2,
                2,
                {(0, 0): (90, 140, 210)},
            )
            imports_path = root / "generated-image-imports.ts"
            imports_path.write_text(
                "\n".join(
                    [
                        'import image0 from "../../image-database/cards/wave2/gems/Legacy Card.jpg"',
                        'import image1 from "../../image-database/cards/wave2/relics/Other Card.jpg"',
                        "export const CARD_IMAGE_IMPORTS: Record<string, string> = {",
                        "  legacy_card: image0,",
                        "}",
                    ]
                ),
                encoding="utf-8",
            )
            manifest = write_manifest(
                root / "manifest.json",
                {
                    "sources": {"original": "pack/original"},
                    "cards": [
                        {
                            "web_id": "legacy_card",
                            "web_name": "Legacy Card",
                            "sheet": "sheet.png",
                            "grid": "2x2",
                            "col": 0,
                            "row": 0,
                        }
                    ],
                },
            )
            db = root / "image-database"
            code, output = run_cli(
                [
                    "preflight",
                    str(manifest),
                    "--role",
                    "original",
                    "--card-imports",
                    str(imports_path),
                    "--original-dir",
                    str(root / "pack/original"),
                    "--image-database",
                    str(db),
                ]
            )
            self.assertEqual(code, 0, output)
            self.assertIn("cards/wave2/gems/Legacy Card.jpg", output)
            self.assertIn("create", output)
            self.assertFalse(db.exists())

            code, output = run_cli(
                [
                    "import",
                    str(manifest),
                    "--role",
                    "original",
                    "--card-imports",
                    str(imports_path),
                    "--original-dir",
                    str(root / "pack/original"),
                    "--image-database",
                    str(db),
                    "--apply",
                ]
            )
            self.assertEqual(code, 0, output)
            target = db / "cards/wave2/gems/Legacy Card.jpg"
            self.assertTrue(target.is_file())
            with Image.open(target) as image:
                assert_color_close(self, image.getpixel((20, 25)), (90, 140, 210))

    def test_legacy_card_missing_target_reports_error(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / "pack/original").mkdir(parents=True)
            imports_path = root / "generated.ts"
            imports_path.write_text(
                "export const CARD_IMAGE_IMPORTS = {\n}\n",
                encoding="utf-8",
            )
            manifest = write_manifest(
                root / "manifest.json",
                {
                    "sources": {"original": "pack/original"},
                    "cards": [
                        {
                            "web_id": "unknown_card",
                            "sheet": "sheet.png",
                            "grid": "1x1",
                            "col": 0,
                            "row": 0,
                        }
                    ],
                },
            )
            code, output = run_cli(
                [
                    "preflight",
                    str(manifest),
                    "--role",
                    "original",
                    "--card-imports",
                    str(imports_path),
                    "--image-database",
                    str(root / "db"),
                ]
            )
            self.assertEqual(code, 1, output)
            self.assertIn("target is required", output)


if __name__ == "__main__":
    unittest.main(verbosity=2)
