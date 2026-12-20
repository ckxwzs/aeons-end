#!/usr/bin/env python3
"""Tests for the Card Review server. All writes stay in temporary directories."""
from __future__ import annotations

import base64
import contextlib
import hashlib
import http.client
import io
import json
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

from PIL import Image, features

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import server as srv  # noqa: E402


def make_image_bytes(fmt: str, color=(200, 30, 30), size=(16, 16)) -> bytes:
    buf = io.BytesIO()
    img = Image.new("RGB", size, color)
    img.save(buf, format=fmt)
    return buf.getvalue()


def data_url(raw: bytes, mime: str = "png") -> str:
    return f"data:image/{mime};base64,{base64.b64encode(raw).decode('ascii')}"


def http_request(base: str, method: str, path: str, body: bytes | None = None, headers=None):
    req = urllib.request.Request(base + path, data=body, method=method)
    for key, value in (headers or {}).items():
        req.add_header(key, value)
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            return resp.status, dict(resp.headers), resp.read()
    except urllib.error.HTTPError as exc:
        return exc.code, dict(exc.headers), exc.read()


class Fixture:
    def __init__(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.project = root / "project"
        self.project.mkdir()
        self.data_dir = root / "card-review-data"
        self.static_dir = root / "static"
        self.static_dir.mkdir()
        self.asset_dir = root / "assets"
        self.asset_dir.mkdir()
        (self.static_dir / "index.html").write_text("<html>index</html>", encoding="utf-8")
        (self.static_dir / "app.js").write_text("console.log('app');", encoding="utf-8")
        (self.static_dir / "style.css").write_text("body{}", encoding="utf-8")
        self.zh_png = self.asset_dir / "alpha-zh.png"
        self.en_jpg = self.asset_dir / "alpha-en.jpg"
        self.zh_png.write_bytes(make_image_bytes("PNG"))
        self.en_jpg.write_bytes(make_image_bytes("JPEG", color=(10, 120, 220)))
        self.cards = [
            {
                "id": "alpha",
                "en": "Alpha Base",
                "zh": "阿尔法基础",
                "type": "gem",
                "set": "Base",
                "tier": 1,
                "owner": "",
                "image": str(self.zh_png),
                "english": str(self.en_jpg),
                "hasZhImage": True,
                "imageStatus": "ok",
            },
            {
                "id": "beta",
                "en": "Beta Base",
                "zh": "",
                "type": "spell",
                "set": "Depths",
                "tier": 2,
                "owner": "Mage",
                "image": str(self.asset_dir / "missing.png"),
                "english": "",
                "hasZhImage": False,
                "imageStatus": "missing",
            },
        ]
        self.server = None
        self.thread = None
        self.base = ""

    def start(self):
        previous = srv.build_catalog
        srv.build_catalog = lambda project: self.cards
        try:
            self.server = srv.make_server(
                self.project, self.data_dir, 0, self.static_dir
            )
        finally:
            srv.build_catalog = previous
        # Keep the fake catalog available through the server instance cache.
        self.server._catalog = self.cards
        self.base = f"http://127.0.0.1:{self.server.server_port}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def stop(self):
        if self.server is not None:
            self.server.shutdown()
            self.server.server_close()
            self.server = None
        if self.thread is not None:
            self.thread.join(timeout=5)
            self.thread = None
        self.tmp.cleanup()

    def origin(self):
        return self.base

    def save_headers(self, origin=None, token="1"):
        return {
            "Content-Type": "application/json",
            "Origin": self.base if origin is None else origin,
            "X-Review": token,
        }

    def post_save(self, payload, headers=None):
        body = json.dumps(payload).encode("utf-8")
        return http_request(
            self.base, "POST", "/api/save", body, headers or self.save_headers()
        )

    @contextlib.contextmanager
    def running(self):
        self.start()
        try:
            yield self
        finally:
            self.stop()


class ServerTests(unittest.TestCase):
    def setUp(self):
        self.fx = Fixture()
        self.fx.start()

    def tearDown(self):
        self.fx.stop()

    def json_of(self, response):
        return json.loads(response[2].decode("utf-8"))

    # -- static and pages -------------------------------------------------
    def test_static_whitelist(self):
        status, headers, body = http_request(self.fx.base, "GET", "/")
        self.assertEqual(status, 200)
        self.assertIn("text/html", headers["Content-Type"])
        self.assertEqual(body, b"<html>index</html>")
        status, headers, _ = http_request(self.fx.base, "GET", "/app.js")
        self.assertEqual(status, 200)
        self.assertIn("javascript", headers["Content-Type"])
        status, headers, _ = http_request(self.fx.base, "GET", "/style.css")
        self.assertEqual(status, 200)
        self.assertIn("text/css", headers["Content-Type"])
        for path in ["/server.py", "/catalog.py", "/%2e%2e/server.py", "/other"]:
            status, _, _ = http_request(self.fx.base, "GET", path)
            self.assertEqual(status, 404, path)

    # -- cards API --------------------------------------------------------
    def test_cards_payload_shape_and_no_paths(self):
        status, _, body = http_request(self.fx.base, "GET", "/api/cards")
        self.assertEqual(status, 200)
        data = json.loads(body.decode("utf-8"))
        self.assertEqual([c["id"] for c in data["cards"]], ["alpha", "beta"])
        alpha, beta = data["cards"]
        self.assertEqual(
            set(alpha.keys()),
            {
                "id", "en", "zh", "type", "set", "tier", "owner",
                "hasZhImage", "imageStatus", "hasEnglish", "draft",
            },
        )
        self.assertTrue(alpha["hasEnglish"])
        self.assertFalse(beta["hasEnglish"])
        self.assertIsNone(alpha["draft"])
        self.assertIsNone(beta["draft"])
        text = body.decode("utf-8")
        self.assertNotIn(str(self.fx.asset_dir), text)
        self.assertNotIn(".png", text)
        self.assertNotIn(".jpg", text)

    # -- image endpoints --------------------------------------------------
    def test_official_and_english_images(self):
        status, headers, body = http_request(self.fx.base, "GET", "/image/alpha/current")
        self.assertEqual(status, 200)
        self.assertEqual(body, self.fx.zh_png.read_bytes())
        self.assertEqual(headers["Content-Type"], "image/png")
        status, headers, body = http_request(self.fx.base, "GET", "/image/alpha/english")
        self.assertEqual(status, 200)
        self.assertEqual(body, self.fx.en_jpg.read_bytes())
        self.assertEqual(headers["Content-Type"], "image/jpeg")
        self.assertEqual(http_request(self.fx.base, "GET", "/image/alpha/draft")[0], 404)
        self.assertEqual(http_request(self.fx.base, "GET", "/image/beta/current")[0], 404)
        self.assertEqual(http_request(self.fx.base, "GET", "/image/beta/english")[0], 404)
        for bad in [
            "/image/unknown/current",
            "/image/..%2f..%2fsecret/current",
            "/image/alpha/other",
            "/image/alpha/current/extra",
        ]:
            self.assertEqual(http_request(self.fx.base, "GET", bad)[0], 404, bad)

    # -- save guards ------------------------------------------------------
    def test_save_requires_guards(self):
        payload = {"id": "alpha", "name": "N", "note": "", "confirmed": False}
        body = json.dumps(payload).encode("utf-8")

        headers = self.fx.save_headers()
        headers.pop("X-Review")
        self.assertEqual(http_request(self.fx.base, "POST", "/api/save", body, headers)[0], 403)

        self.assertEqual(
            http_request(self.fx.base, "POST", "/api/save", body, self.fx.save_headers(token="0"))[0],
            403,
        )

        headers = self.fx.save_headers()
        headers.pop("Origin")
        self.assertEqual(http_request(self.fx.base, "POST", "/api/save", body, headers)[0], 403)

        self.assertEqual(
            self.fx.post_save(payload, self.fx.save_headers(origin="http://evil.example"))[0],
            403,
        )
        self.assertEqual(
            self.fx.post_save(payload, self.fx.save_headers(origin="http://localhost:9"))[0],
            403,
        )

        # Non-loopback Host is rejected.
        headers = self.fx.save_headers()
        headers["Host"] = "example.com:80"
        self.assertEqual(http_request(self.fx.base, "POST", "/api/save", body, headers)[0], 403)

        # Missing Content-Type and malformed JSON.
        headers = self.fx.save_headers()
        headers["Content-Type"] = "text/plain"
        self.assertEqual(http_request(self.fx.base, "POST", "/api/save", body, headers)[0], 415)
        self.assertEqual(
            http_request(self.fx.base, "POST", "/api/save", b"{bad", self.fx.save_headers())[0],
            400,
        )
        self.assertEqual(self.fx.post_save({"id": "nope", "name": "", "note": "", "confirmed": False})[0], 404)
        self.assertEqual(self.fx.post_save({"id": "../x", "name": "", "note": "", "confirmed": False})[0], 400)
        self.assertEqual(self.fx.post_save({"id": "alpha", "name": 1, "note": "", "confirmed": False})[0], 400)
        self.assertEqual(self.fx.post_save({"id": "alpha", "name": "", "note": "", "confirmed": "no"})[0], 400)

    # -- save lifecycle ---------------------------------------------------
    def test_save_creates_draft_with_image_and_base_fields(self):
        png = make_image_bytes("PNG", color=(1, 2, 3))
        status, _, body = self.fx.post_save(
            {
                "id": "alpha",
                "name": "新名字",
                "note": "检查备注",
                "confirmed": False,
                "imageData": data_url(png, "png"),
            }
        )
        self.assertEqual(status, 200)
        data = self.json_of((status, {}, body))
        self.assertTrue(data["ok"])
        self.assertEqual(data["draft"], {
            "name": "新名字", "note": "检查备注", "image": True, "confirmed": False,
        })
        sha = hashlib.sha256(png).hexdigest()
        draft_path = self.fx.data_dir / "alpha.json"
        self.assertTrue(draft_path.is_file())
        stored = json.loads(draft_path.read_text(encoding="utf-8"))
        self.assertEqual(stored, {
            "id": "alpha",
            "name": "新名字",
            "note": "检查备注",
            "confirmed": False,
            "image": f"alpha-{sha}.png",
            "baseZh": "阿尔法基础",
            "baseImageSha256": hashlib.sha256(self.fx.zh_png.read_bytes()).hexdigest(),
        })
        self.assertEqual((self.fx.data_dir / stored["image"]).read_bytes(), png)
        status, headers, img_body = http_request(self.fx.base, "GET", "/image/alpha/draft")
        self.assertEqual(status, 200)
        self.assertEqual(img_body, png)
        self.assertEqual(headers["Content-Type"], "image/png")
        cards = self.json_of(http_request(self.fx.base, "GET", "/api/cards"))
        alpha = cards["cards"][0]
        self.assertEqual(alpha["draft"], {
            "name": "新名字", "note": "检查备注", "image": True, "confirmed": False,
        })

    def test_image_omit_null_replace_and_formats(self):
        png = make_image_bytes("PNG", color=(4, 5, 6))
        jpg = make_image_bytes("JPEG", color=(7, 8, 9))
        webp = make_image_bytes("WEBP", color=(10, 11, 12))
        status, _, _ = self.fx.post_save(
            {"id": "alpha", "name": "A", "note": "", "confirmed": False, "imageData": data_url(png, "png")}
        )
        self.assertEqual(status, 200)
        stored = json.loads((self.fx.data_dir / "alpha.json").read_text(encoding="utf-8"))
        first_image = stored["image"]

        # Omit imageData: keep existing image.
        status, _, body = self.fx.post_save({"id": "alpha", "name": "A2", "note": "", "confirmed": False})
        self.assertEqual(status, 200)
        self.assertTrue(self.json_of((status, {}, body))["draft"]["image"])
        stored = json.loads((self.fx.data_dir / "alpha.json").read_text(encoding="utf-8"))
        self.assertEqual(stored["image"], first_image)

        # Replace with JPEG.
        status, _, body = self.fx.post_save(
            {"id": "alpha", "name": "A3", "note": "", "confirmed": False, "imageData": data_url(jpg, "jpeg")}
        )
        self.assertEqual(status, 200)
        stored = json.loads((self.fx.data_dir / "alpha.json").read_text(encoding="utf-8"))
        self.assertEqual(stored["image"], f"alpha-{hashlib.sha256(jpg).hexdigest()}.jpg")
        self.assertEqual(http_request(self.fx.base, "GET", "/image/alpha/draft")[2], jpg)

        if features.check("webp"):
            status, _, body = self.fx.post_save(
                {"id": "alpha", "name": "A4", "note": "", "confirmed": False, "imageData": data_url(webp, "webp")}
            )
            self.assertEqual(status, 200)
            stored = json.loads((self.fx.data_dir / "alpha.json").read_text(encoding="utf-8"))
            self.assertTrue(stored["image"].endswith(".webp"))
            self.assertEqual(http_request(self.fx.base, "GET", "/image/alpha/draft")[2], webp)

        # Null clears image.
        status, _, body = self.fx.post_save(
            {"id": "alpha", "name": "A5", "note": "", "confirmed": False, "imageData": None}
        )
        self.assertEqual(status, 200)
        self.assertFalse(self.json_of((status, {}, body))["draft"]["image"])
        stored = json.loads((self.fx.data_dir / "alpha.json").read_text(encoding="utf-8"))
        self.assertEqual(stored["image"], "")
        self.assertEqual(http_request(self.fx.base, "GET", "/image/alpha/draft")[0], 404)

    def test_invalid_and_oversized_images_rejected(self):
        png = make_image_bytes("PNG")
        jpg = make_image_bytes("JPEG")
        bad_payloads = [
            "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
            "data:image/png;base64,not-base64!!!",
            "data:image/png;base64," + base64.b64encode(b"not an image").decode(),
            data_url(jpg, "png"),
            "data:image/gif;base64," + base64.b64encode(make_image_bytes("GIF")).decode(),
            123,
        ]
        for bad in bad_payloads:
            status, _, body = self.fx.post_save(
                {"id": "alpha", "name": "X", "note": "", "confirmed": False, "imageData": bad}
            )
            self.assertEqual(status, 400, bad)
            self.assertIn("error", self.json_of((status, {}, body)))
        self.assertFalse((self.fx.data_dir / "alpha.json").exists())

        old_limit = srv.MAX_IMAGE_BYTES
        try:
            srv.MAX_IMAGE_BYTES = 64
            status, _, _ = self.fx.post_save(
                {"id": "alpha", "name": "X", "note": "", "confirmed": False, "imageData": data_url(png, "png")}
            )
            self.assertEqual(status, 413)
        finally:
            srv.MAX_IMAGE_BYTES = old_limit

        # Oversized Content-Length is rejected before reading the body.
        conn = http.client.HTTPConnection("127.0.0.1", self.fx.server.server_port, timeout=5)
        try:
            conn.putrequest("POST", "/api/save")
            conn.putheader("Host", f"127.0.0.1:{self.fx.server.server_port}")
            conn.putheader("Origin", self.fx.base)
            conn.putheader("X-Review", "1")
            conn.putheader("Content-Type", "application/json")
            conn.putheader("Content-Length", str(srv.MAX_REQUEST_BYTES + 1))
            conn.endheaders()
            resp = conn.getresponse()
            self.assertEqual(resp.status, 413)
            resp.read()
        finally:
            conn.close()

    def test_confirm_requires_content(self):
        status, _, _ = self.fx.post_save(
            {"id": "beta", "name": "   ", "note": "", "confirmed": True}
        )
        self.assertEqual(status, 400)
        self.assertFalse((self.fx.data_dir / "beta.json").exists())

        status, _, body = self.fx.post_save(
            {"id": "beta", "name": "", "note": "说明", "confirmed": True}
        )
        self.assertEqual(status, 200)
        self.assertTrue(self.json_of((status, {}, body))["draft"]["confirmed"])

        status, _, body = self.fx.post_save(
            {"id": "beta", "name": "", "note": "", "confirmed": True,
             "imageData": data_url(make_image_bytes("PNG"), "png")}
        )
        self.assertEqual(status, 200)
        self.assertTrue(self.json_of((status, {}, body))["draft"]["image"])

        # Confirming after clearing the only content is rejected.
        status, _, _ = self.fx.post_save(
            {"id": "beta", "name": "", "note": "", "confirmed": True, "imageData": None}
        )
        self.assertEqual(status, 400)

    def test_base_fields_preserved_across_reopen(self):
        status, _, _ = self.fx.post_save(
            {"id": "alpha", "name": "第一次", "note": "", "confirmed": False}
        )
        self.assertEqual(status, 200)
        first = json.loads((self.fx.data_dir / "alpha.json").read_text(encoding="utf-8"))
        self.assertEqual(first["baseZh"], "阿尔法基础")
        self.assertEqual(
            first["baseImageSha256"],
            hashlib.sha256(self.fx.zh_png.read_bytes()).hexdigest(),
        )

        self.fx.cards[0]["zh"] = "后续新值"
        self.fx.zh_png.write_bytes(make_image_bytes("PNG", color=(99, 99, 99)))
        status, _, _ = self.fx.post_save(
            {"id": "alpha", "name": "第二次", "note": "", "confirmed": True}
        )
        self.assertEqual(status, 200)
        second = json.loads((self.fx.data_dir / "alpha.json").read_text(encoding="utf-8"))
        self.assertEqual(second["baseZh"], "阿尔法基础")
        self.assertEqual(second["baseImageSha256"], first["baseImageSha256"])
        self.assertEqual(second["name"], "第二次")
        self.assertTrue(second["confirmed"])

    def test_beta_missing_official_image_has_empty_base_sha(self):
        status, _, _ = self.fx.post_save(
            {"id": "beta", "name": "B", "note": "N", "confirmed": False}
        )
        self.assertEqual(status, 200)
        stored = json.loads((self.fx.data_dir / "beta.json").read_text(encoding="utf-8"))
        self.assertEqual(stored["baseZh"], "")
        self.assertEqual(stored["baseImageSha256"], "")
        self.assertEqual(stored["image"], "")
        self.assertEqual(set(stored.keys()), {
            "id", "name", "note", "confirmed", "image", "baseZh", "baseImageSha256",
        })

    # -- path safety ------------------------------------------------------
    def test_tampered_draft_image_name_is_ignored(self):
        self.fx.data_dir.mkdir(parents=True, exist_ok=True)
        outside = self.fx.tmp.name + "/secret.png"
        Path(outside).write_bytes(make_image_bytes("PNG"))
        (self.fx.data_dir / "alpha.json").write_text(
            json.dumps({
                "id": "alpha", "name": "Tampered", "note": "", "confirmed": False,
                "image": "../secret.png", "baseZh": "x", "baseImageSha256": "",
            }),
            encoding="utf-8",
        )
        self.assertEqual(http_request(self.fx.base, "GET", "/image/alpha/draft")[0], 404)
        cards = self.json_of(http_request(self.fx.base, "GET", "/api/cards"))
        self.assertFalse(cards["cards"][0]["draft"]["image"])
        status, _, body = self.fx.post_save(
            {"id": "alpha", "name": "Fixed", "note": "", "confirmed": False}
        )
        self.assertEqual(status, 200)
        stored = json.loads((self.fx.data_dir / "alpha.json").read_text(encoding="utf-8"))
        self.assertEqual(stored["image"], "")

    # -- export -----------------------------------------------------------
    def test_export_zip_contains_drafts_and_images(self):
        png = make_image_bytes("PNG", color=(50, 60, 70))
        self.fx.post_save(
            {"id": "alpha", "name": "导出", "note": "备注", "confirmed": True,
             "imageData": data_url(png, "png")}
        )
        self.fx.post_save({"id": "beta", "name": "Beta", "note": "", "confirmed": False})
        status, headers, body = http_request(self.fx.base, "GET", "/api/export")
        self.assertEqual(status, 200)
        self.assertEqual(headers["Content-Type"], "application/zip")
        self.assertIn("attachment", headers.get("Content-Disposition", ""))
        with zipfile.ZipFile(io.BytesIO(body)) as zf:
            names = set(zf.namelist())
            stored = json.loads((self.fx.data_dir / "alpha.json").read_text(encoding="utf-8"))
            image_name = stored["image"]
            self.assertEqual(names, {"alpha.json", "beta.json", image_name})
            self.assertEqual(zf.read(image_name), png)
            exported_alpha = json.loads(zf.read("alpha.json").decode("utf-8"))
            self.assertEqual(exported_alpha["baseZh"], "阿尔法基础")
            self.assertEqual(exported_alpha["baseImageSha256"], stored["baseImageSha256"])
            for name in names:
                self.assertNotIn("..", name)
                self.assertNotIn("/", name)
                self.assertNotIn("\\", name)

    def test_export_with_no_drafts_is_empty_zip(self):
        status, headers, body = http_request(self.fx.base, "GET", "/api/export")
        self.assertEqual(status, 200)
        with zipfile.ZipFile(io.BytesIO(body)) as zf:
            self.assertEqual(zf.namelist(), [])

    # -- concurrent saves -------------------------------------------------
    def test_concurrent_saves_for_same_id_leave_valid_files(self):
        errors = []

        def worker(index):
            try:
                status, _, _ = self.fx.post_save(
                    {"id": "alpha", "name": f"N{index}", "note": "n", "confirmed": False}
                )
                if status != 200:
                    errors.append(status)
            except Exception as exc:  # pragma: no cover
                errors.append(str(exc))

        threads = [threading.Thread(target=worker, args=(i,)) for i in range(8)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        self.assertEqual(errors, [])
        stored = json.loads((self.fx.data_dir / "alpha.json").read_text(encoding="utf-8"))
        self.assertTrue(stored["name"].startswith("N"))
        leftovers = [p.name for p in self.fx.data_dir.iterdir() if p.name.startswith(".tmp-")]
        self.assertEqual(leftovers, [])


class CliTests(unittest.TestCase):
    def _free_port(self) -> int:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.bind(("127.0.0.1", 0))
            return sock.getsockname()[1]

    def _launch(self, extra_args):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        static_dir = root / "static"
        static_dir.mkdir()
        (static_dir / "index.html").write_text("<html>cli</html>", encoding="utf-8")
        (static_dir / "app.js").write_text("", encoding="utf-8")
        (static_dir / "style.css").write_text("", encoding="utf-8")
        data_dir = root / "data"
        project = root / "project"
        project.mkdir()
        proc = subprocess.Popen(
            [
                sys.executable, "-X", "utf8", str(HERE / "server.py"),
                "--no-open", "--project", str(project),
                "--data-dir", str(data_dir),
                "--static-dir", str(static_dir),
                *extra_args,
            ],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        self.addCleanup(self._stop_proc, proc)
        line = proc.stdout.readline().strip()
        self.assertTrue(line.startswith("Card Review: http://127.0.0.1:"), line)
        url = line.split("Card Review: ", 1)[1]
        self.assertTrue(data_dir.is_dir())
        return proc, url, tmp.name

    def _stop_proc(self, proc):
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:  # pragma: no cover
                proc.kill()
                proc.wait(timeout=5)
        for stream in (proc.stdout, proc.stderr):
            if stream is not None:
                stream.close()

    def test_cli_auto_port_no_open_temp_data_dir(self):
        proc, url, tmp_name = self._launch(["--port", "0"])
        self.assertTrue(url.endswith("/"))
        port = int(url.rsplit(":", 1)[1].rstrip("/"))
        self.assertGreater(port, 0)
        status, _, body = http_request(url.rstrip("/"), "GET", "/")
        self.assertEqual(status, 200)
        self.assertEqual(body, b"<html>cli</html>")
        self.assertEqual(http_request(url.rstrip("/"), "GET", "/server.py")[0], 404)
        self.assertEqual(proc.poll(), None)

    def test_cli_fixed_port(self):
        port = self._free_port()
        proc, url, _ = self._launch(["--port", str(port)])
        self.assertEqual(url, f"http://127.0.0.1:{port}/")
        status, _, _ = http_request(url.rstrip("/"), "GET", "/app.js")
        self.assertEqual(status, 200)


if __name__ == "__main__":
    unittest.main(verbosity=2)
