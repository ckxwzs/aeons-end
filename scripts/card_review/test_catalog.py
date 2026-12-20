import hashlib
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from catalog import build_catalog

REQUIRED_KEYS = {
    "id", "en", "zh", "type", "set", "tier", "owner",
    "image", "english", "hasZhImage", "imageStatus",
}


def _sha256_bytes(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def _write_fixture(tmp: Path, cards, zh_names, zh_mapping=None, s1_mapping=None,
                   backups=None, review=None, crops=None, omit_imports=()):
    project = tmp / "project"
    (project / "aeons-end-engine" / "dist").mkdir(parents=True)
    (project / "aeons-end-ui" / "src" / "i18n").mkdir(parents=True)
    (project / "scripts").mkdir(parents=True)
    (project / "image-database" / "cards").mkdir(parents=True)

    js_cards = []
    imports = []
    for index, card in enumerate(cards):
        js_card = {key: value for key, value in card.items()
                   if key not in ("image_rel", "image_bytes", "group")}
        js_cards.append(js_card)
        if card["id"] in omit_imports:
            continue
        image_file = project / "image-database" / card["image_rel"]
        image_file.parent.mkdir(parents=True, exist_ok=True)
        image_file.write_bytes(card["image_bytes"])
        imports.append(f'import image{index} from "../../image-database/{card["image_rel"]}"')

    data_js = (
        f"exports.INITIAL_CARDS = {{}};\n"
        f"exports.ALL_MARKET_CARDS = {{}};\n"
        f"exports.MAGE_UNIQUE_CARDS = {{}};\n"
        f"exports.ALL_NEMESIS_CARDS = {{}};\n"
        f"exports.NEMESES = {{}};\n"
        f"const cards = {json.dumps(js_cards, ensure_ascii=False)};\n"
        "for (const card of cards) {\n"
        "  if (card.set === 'basic_nemesis') exports.ALL_NEMESIS_CARDS[card.id] = card;\n"
        "  else exports.INITIAL_CARDS[card.id] = card;\n"
        "}\n"
        "exports.getCard = (id) => exports.ALL_NEMESIS_CARDS[id] || exports.INITIAL_CARDS[id];\n"
    )
    (project / "aeons-end-engine" / "dist" / "data.js").write_text(data_js, encoding="utf-8")

    generated = "\n".join(imports) + "\n"
    generated += "export const CARD_IMAGE_IMPORTS: Record<string, string> = {\n"
    for index, card in enumerate(cards):
        if card["id"] in omit_imports:
            continue
        generated += f"  {card['id']}: image{index},\n"
    generated += "}\n"
    (project / "aeons-end-ui" / "src" / "generated-image-imports.ts").write_text(generated, encoding="utf-8")

    display = "export const cardNamesZh: Record<string, string> = {\n"
    for card_id, value in zh_names.items():
        display += f"  {card_id}: '{value}',\n"
    display += "}\n"
    (project / "aeons-end-ui" / "src" / "i18n" / "display.ts").write_text(display, encoding="utf-8")

    for name, payload in (("tts-patch-mapping.json", zh_mapping), ("s1-patch-mapping.json", s1_mapping)):
        if payload is not None:
            (project / "scripts" / name).write_text(
                json.dumps({"cards": [{"web_id": card_id} for card_id in payload]}),
                encoding="utf-8",
            )
    for relative, content in (backups or {}).items():
        path = project / "image-database" / ".backup" / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
    if review is not None:
        (project / "image-database" / ".card-review-zh.json").write_text(
            json.dumps(review), encoding="utf-8"
        )
    for relative, content in (crops or {}).items():
        path = tmp / "research" / "audit" / "s1-card-images" / "crops" / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
    return project


class CatalogRealProjectTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.project = Path(__file__).resolve().parents[2]
        cls.catalog = build_catalog(cls.project)
        cls.by_id = {item["id"]: item for item in cls.catalog}

    def test_counts_and_evidence_match_current_project(self):
        self.assertEqual(len(self.catalog), 335)
        self.assertEqual(len(self.by_id), 335)
        statuses = {status: 0 for status in ("zh", "en", "unknown")}
        for item in self.catalog:
            self.assertTrue(REQUIRED_KEYS.issubset(item.keys()))
            statuses[item["imageStatus"]] += 1
            self.assertTrue(Path(item["image"]).is_absolute())
            self.assertTrue(Path(item["image"]).is_file())
            self.assertEqual(item["hasZhImage"], item["imageStatus"] == "zh")
            if item["imageStatus"] == "zh":
                self.assertTrue(item["english"])
                self.assertTrue(Path(item["english"]).is_absolute())
                self.assertTrue(Path(item["english"]).is_file())
            if item["imageStatus"] == "en":
                self.assertEqual(item["english"], item["image"])
        self.assertEqual(statuses, {"zh": 142, "en": 193, "unknown": 0})
        self.assertEqual(sum(1 for item in self.catalog if item["zh"]), 249)
        self.assertEqual(sum(1 for item in self.catalog if not item["zh"]), 86)

    def test_zh_images_use_crops_or_backups_and_zh_name_is_not_image(self):
        cinder = self.by_id["cinder"]
        self.assertEqual(cinder["imageStatus"], "zh")
        self.assertTrue(cinder["hasZhImage"])
        self.assertTrue(Path(cinder["english"]).name == "cinder_en.png")
        self.assertTrue(cinder["zh"])

        agony = self.by_id["agony_field"]
        self.assertEqual(agony["imageStatus"], "zh")
        self.assertTrue(agony["hasZhImage"])
        self.assertIn(".backup", agony["english"])

        absorb = self.by_id["absorb"]
        self.assertEqual(absorb["imageStatus"], "en")
        self.assertFalse(absorb["hasZhImage"])
        self.assertEqual(absorb["english"], absorb["image"])
        self.assertTrue(absorb["zh"])

    def test_old_crooked_mask_cards_are_present_and_owned(self):
        for card_id in ("burden", "corrupter", "afflict_crooked_mask", "blind_abandon"):
            self.assertIn(card_id, self.by_id)
            self.assertEqual(self.by_id[card_id]["owner"], "crooked_mask_core")
        self.assertEqual(self.by_id["blind_abandon_btb"]["owner"], "crooked_mask")
        self.assertEqual(self.by_id["afflict_crooked_mask"]["zh"], "")


class CatalogFixtureTest(unittest.TestCase):
    def test_review_hash_match_marks_zh_and_mismatch_marks_unknown(self):
        cards = [
            {"id": "alpha", "name": "Alpha", "type": "gem", "set": "wave1",
             "image_rel": "cards/wave1/alpha.jpg", "image_bytes": b"alpha-zh"},
            {"id": "beta", "name": "Beta", "type": "relic", "set": "wave1",
             "image_rel": "cards/wave1/beta.jpg", "image_bytes": b"beta-zh"},
            {"id": "gamma", "name": "Gamma", "type": "attack", "set": "basic_nemesis",
             "tier": 1, "image_rel": "cards/wave9/gamma.jpg", "image_bytes": b"gamma-en"},
        ]
        with tempfile.TemporaryDirectory() as tmp_value:
            tmp = Path(tmp_value)
            review = {
                "alpha": _sha256_bytes(b"alpha-zh"),
                "beta": "0" * 64,
            }
            project = _write_fixture(
                tmp, cards, {"alpha": "阿尔法"}, review=review,
            )
            by_id = {item["id"]: item for item in build_catalog(project)}

        self.assertEqual(by_id["alpha"]["imageStatus"], "zh")
        self.assertTrue(by_id["alpha"]["hasZhImage"])
        self.assertEqual(by_id["alpha"]["zh"], "阿尔法")
        self.assertEqual(by_id["alpha"]["english"], "")
        self.assertEqual(by_id["alpha"]["tier"], None)

        self.assertEqual(by_id["beta"]["imageStatus"], "unknown")
        self.assertFalse(by_id["beta"]["hasZhImage"])
        self.assertEqual(by_id["beta"]["zh"], "")

        self.assertEqual(by_id["gamma"]["imageStatus"], "en")
        self.assertFalse(by_id["gamma"]["hasZhImage"])
        self.assertEqual(by_id["gamma"]["english"], by_id["gamma"]["image"])
        self.assertEqual(by_id["gamma"]["tier"], 1)
        self.assertEqual(by_id["gamma"]["owner"], "")

    def test_static_mapping_requires_actual_image_change(self):
        cards = [
            {"id": "delta", "name": "Delta", "type": "spell", "set": "wave1",
             "image_rel": "cards/wave1/delta.jpg", "image_bytes": b"delta-zh"},
            {"id": "epsilon", "name": "Epsilon", "type": "spell", "set": "wave1",
             "image_rel": "cards/wave1/epsilon.jpg", "image_bytes": b"epsilon-en"},
            {"id": "zeta", "name": "Zeta", "type": "gem", "set": "wave1",
             "image_rel": "cards/wave1/zeta.jpg", "image_bytes": b"zeta-en"},
            {"id": "omega", "name": "Omega", "type": "relic", "set": "wave1",
             "image_rel": "cards/wave1/omega.jpg", "image_bytes": b"omega"},
        ]
        backups = {
            "20260101-000000/cards/wave1/delta.jpg": b"delta-en",
            "20260101-000000/cards/wave1/epsilon.jpg": b"epsilon-en",
        }
        with tempfile.TemporaryDirectory() as tmp_value:
            tmp = Path(tmp_value)
            project = _write_fixture(
                tmp, cards, {"delta": "德尔塔"},
                zh_mapping=["delta", "epsilon"],
                backups=backups,
                omit_imports=("omega",),
            )
            by_id = {item["id"]: item for item in build_catalog(project)}
            delta_english = project / "image-database" / ".backup" / "20260101-000000" / "cards" / "wave1" / "delta.jpg"

        self.assertEqual(by_id["delta"]["imageStatus"], "zh")
        self.assertTrue(by_id["delta"]["hasZhImage"])
        self.assertEqual(by_id["delta"]["english"], str(delta_english.resolve()))
        self.assertEqual(by_id["delta"]["owner"], "")

        self.assertEqual(by_id["epsilon"]["imageStatus"], "unknown")
        self.assertFalse(by_id["epsilon"]["hasZhImage"])

        self.assertEqual(by_id["zeta"]["imageStatus"], "en")
        self.assertFalse(by_id["zeta"]["hasZhImage"])

        self.assertEqual(by_id["omega"]["imageStatus"], "unknown")
        self.assertFalse(by_id["omega"]["hasZhImage"])
        self.assertEqual(by_id["omega"]["image"], "")

    def test_crop_english_path_is_preferred_for_s1_mapping(self):
        cards = [
            {"id": "theta", "name": "Theta", "type": "gem", "set": "wave1",
             "image_rel": "cards/wave1/theta.jpg", "image_bytes": b"theta-zh"},
        ]
        with tempfile.TemporaryDirectory() as tmp_value:
            tmp = Path(tmp_value)
            project = _write_fixture(
                tmp, cards, {"theta": "西塔"},
                s1_mapping=["theta"],
                backups={"20260101-000000/cards/wave1/theta.jpg": b"theta-en"},
                crops={"theta_en.png": b"theta-crop-en"},
            )
            item = build_catalog(project)[0]
            crop_path = tmp / "research" / "audit" / "s1-card-images" / "crops" / "theta_en.png"

        self.assertEqual(item["imageStatus"], "zh")
        self.assertTrue(item["hasZhImage"])
        self.assertEqual(item["english"], str(crop_path.resolve()))


if __name__ == "__main__":
    unittest.main()
