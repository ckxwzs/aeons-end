#!/usr/bin/env python3
"""Local review server for card localization drafts."""
from __future__ import annotations

import argparse
import base64
import binascii
import hashlib
import io
import json
import os
import re
import sys
import tempfile
import threading
import webbrowser
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

try:
    from catalog import build_catalog
except Exception:  # catalog.py is supplied separately; tests may inject one.
    build_catalog = None

try:
    from PIL import Image
except Exception:  # pragma: no cover - PIL is part of the runtime environment
    Image = None

MAX_IMAGE_BYTES = 8 * 1024 * 1024
MAX_REQUEST_BYTES = 12 * 1024 * 1024
MAX_NAME_LEN = 300
MAX_NOTE_LEN = 20000
MAX_IMAGE_PIXELS = 50_000_000

ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,119}$")
IMAGE_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]*\.(png|jpg|webp)$")
DATA_URL_RE = re.compile(
    r"^data:image/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$", re.IGNORECASE
)

MIME_BY_EXT = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
}

STATIC_ROUTES = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/index.html": ("index.html", "text/html; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/style.css": ("style.css", "text/css; charset=utf-8"),
}

LOOPBACK_HOSTS = {"127.0.0.1", "localhost", "::1"}


class ApiError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


def _safe_id(card_id) -> bool:
    return isinstance(card_id, str) and bool(ID_RE.match(card_id)) and ".." not in card_id


def _sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _sha256_file(path: Path) -> str:
    try:
        if not path.is_file():
            return ""
        h = hashlib.sha256()
        with path.open("rb") as fh:
            for chunk in iter(lambda: fh.read(1 << 20), b""):
                h.update(chunk)
        return h.hexdigest()
    except OSError:
        return ""


def _draft_file(data_dir: Path, card_id: str) -> Path:
    return data_dir / f"{card_id}.json"


def _safe_draft_image_name(name) -> str:
    if not isinstance(name, str) or not name:
        return ""
    if not IMAGE_NAME_RE.match(name) or "/" in name or "\\" in name or ".." in name:
        return ""
    return name


def _load_draft(data_dir: Path, card_id: str):
    path = _draft_file(data_dir, card_id)
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if not isinstance(raw, dict):
        return None
    image_name = _safe_draft_image_name(raw.get("image", ""))
    if image_name:
        candidate = (data_dir / image_name).resolve()
        if candidate.parent != data_dir.resolve():
            image_name = ""
    return {
        "id": card_id,
        "name": raw.get("name") if isinstance(raw.get("name"), str) else "",
        "note": raw.get("note") if isinstance(raw.get("note"), str) else "",
        "confirmed": bool(raw.get("confirmed", False)),
        "image": image_name,
        "baseZh": raw.get("baseZh") if isinstance(raw.get("baseZh"), str) else "",
        "baseImageSha256": raw.get("baseImageSha256")
        if isinstance(raw.get("baseImageSha256"), str)
        else "",
    }


def _draft_view(draft, data_dir: Path):
    if draft is None:
        return None
    image_name = draft.get("image", "")
    has_image = bool(image_name) and (data_dir / image_name).is_file()
    return {
        "name": draft.get("name", ""),
        "note": draft.get("note", ""),
        "image": has_image,
        "confirmed": bool(draft.get("confirmed", False)),
    }


def _atomic_write_bytes(path: Path, data: bytes) -> None:
    fd, tmp_name = tempfile.mkstemp(prefix=".tmp-", dir=str(path.parent))
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp_name, path)
    except BaseException:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


def _decode_image_data_url(value) -> tuple[bytes, str]:
    if not isinstance(value, str):
        raise ApiError(400, "imageData must be a data URL string or null")
    match = DATA_URL_RE.match(value)
    if not match:
        raise ApiError(400, "imageData must be a png, jpeg or webp data URL")
    mime_kind = match.group(1).lower()
    if mime_kind == "jpg":
        mime_kind = "jpeg"
    b64_text = match.group(2)
    if len(b64_text) > (MAX_IMAGE_BYTES * 4) // 3 + 16:
        raise ApiError(413, "image is too large")
    try:
        raw = base64.b64decode("".join(b64_text.split()), validate=True)
    except (binascii.Error, ValueError):
        raise ApiError(400, "imageData is not valid base64")
    if not raw:
        raise ApiError(400, "imageData is empty")
    if len(raw) > MAX_IMAGE_BYTES:
        raise ApiError(413, "image is too large")
    if Image is None:
        raise ApiError(500, "PIL is unavailable")
    expected_format = {"png": "PNG", "jpeg": "JPEG", "webp": "WEBP"}[mime_kind]
    expected_ext = {"png": "png", "jpeg": "jpg", "webp": "webp"}[mime_kind]
    try:
        with Image.open(io.BytesIO(raw)) as img:
            actual_format = (img.format or "").upper()
            if actual_format != expected_format:
                raise ApiError(400, "imageData format does not match its MIME type")
            width, height = img.size
            if width <= 0 or height <= 0 or width * height > MAX_IMAGE_PIXELS:
                raise ApiError(400, "image dimensions are not allowed")
            img.verify()
    except ApiError:
        raise
    except Exception:
        raise ApiError(400, "imageData is not a valid image")
    return raw, expected_ext


def _split_host(host_header: str):
    if not host_header or any(ch.isspace() for ch in host_header):
        return None
    parsed = urlparse("//" + host_header)
    try:
        port = parsed.port
    except ValueError:
        return None
    hostname = (parsed.hostname or "").lower()
    netloc = parsed.netloc.lower()
    return hostname, netloc, port


class CardReviewServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, address, project: Path, data_dir: Path, static_dir: Path):
        self.project = Path(project).resolve()
        self.data_dir = Path(data_dir).resolve()
        self.static_dir = Path(static_dir).resolve()
        self.lock = threading.RLock()
        self._catalog = None
        super().__init__(address, CardReviewHandler)
        self.data_dir.mkdir(parents=True, exist_ok=True)

    def catalog(self):
        with self.lock:
            if self._catalog is None:
                if build_catalog is None:
                    raise ApiError(500, "catalog.py is not available")
                try:
                    cards = build_catalog(self.project)
                except Exception as exc:
                    raise ApiError(500, f"catalog build failed: {exc}")
                if not isinstance(cards, list):
                    raise ApiError(500, "catalog build returned an invalid value")
                self._catalog = cards
            return self._catalog

    def card_by_id(self, card_id: str):
        for card in self.catalog():
            if isinstance(card, dict) and card.get("id") == card_id:
                return card
        return None


class CardReviewHandler(BaseHTTPRequestHandler):
    server_version = "CardReview/1.0"

    def log_message(self, fmt, *args):
        return

    # -- response helpers -------------------------------------------------
    def _send(self, status: int, body: bytes, content_type: str, extra=None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        if extra:
            for key, value in extra.items():
                self.send_header(key, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _send_json(self, status: int, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self._send(status, body, "application/json; charset=utf-8")

    def _send_error_json(self, status: int, message: str):
        self._send_json(status, {"error": message})

    def _send_file(self, path: Path):
        try:
            if not path.is_file():
                raise FileNotFoundError
            body = path.read_bytes()
        except OSError:
            self._send_error_json(404, "not found")
            return
        mime = MIME_BY_EXT.get(path.suffix.lower(), "application/octet-stream")
        self._send(200, body, mime)

    # -- guards -----------------------------------------------------------
    def _host_info(self):
        info = _split_host(self.headers.get("Host", ""))
        if not info:
            raise ApiError(403, "invalid Host header")
        hostname, netloc, port = info
        if hostname not in LOOPBACK_HOSTS:
            raise ApiError(403, "Host must be loopback")
        return hostname, netloc, port

    def _check_save_guard(self):
        _, netloc, _ = self._host_info()
        origin = self.headers.get("Origin")
        if not origin:
            raise ApiError(403, "missing Origin header")
        parsed = urlparse(origin)
        if parsed.scheme != "http" or parsed.netloc.lower() != netloc:
            raise ApiError(403, "cross-origin request rejected")
        if self.headers.get("X-Review", "").strip() != "1":
            raise ApiError(403, "missing X-Review header")

    def _read_json_body(self):
        ctype = self.headers.get("Content-Type", "")
        if not ctype.lower().startswith("application/json"):
            raise ApiError(415, "Content-Type must be application/json")
        length_header = self.headers.get("Content-Length")
        if length_header is None:
            raise ApiError(411, "Content-Length required")
        try:
            length = int(length_header)
        except ValueError:
            raise ApiError(400, "invalid Content-Length")
        if length < 0 or length > MAX_REQUEST_BYTES:
            raise ApiError(413, "request body is too large")
        raw = self.rfile.read(length)
        if len(raw) != length:
            raise ApiError(400, "incomplete request body")
        try:
            payload = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, ValueError):
            raise ApiError(400, "request body must be valid JSON")
        if not isinstance(payload, dict):
            raise ApiError(400, "request body must be a JSON object")
        return payload

    # -- routes -----------------------------------------------------------
    def do_GET(self):
        try:
            parsed = urlparse(self.path)
            path = parsed.path
            if path == "/api/cards":
                self._handle_cards()
            elif path == "/api/export":
                self._handle_export()
            elif path.startswith("/image/"):
                self._handle_image(path)
            elif path in STATIC_ROUTES:
                self._handle_static(path)
            else:
                raise ApiError(404, "not found")
        except ApiError as exc:
            if self.path.startswith("/api/"):
                self._send_error_json(exc.status, exc.message)
            else:
                self._send(exc.status, exc.message.encode("utf-8"), "text/plain; charset=utf-8")

    def do_HEAD(self):
        self.do_GET()

    def do_POST(self):
        try:
            path = urlparse(self.path).path
            if path == "/api/save":
                self._handle_save()
            else:
                raise ApiError(404, "not found")
        except ApiError as exc:
            self._send_error_json(exc.status, exc.message)

    def _handle_static(self, route: str):
        filename, mime = STATIC_ROUTES[route]
        path = self.server.static_dir / filename
        try:
            if not path.is_file():
                raise FileNotFoundError
            body = path.read_bytes()
        except OSError:
            self._send(404, b"not found", "text/plain; charset=utf-8")
            return
        self._send(200, body, mime)

    def _handle_cards(self):
        cards = self.server.catalog()
        data_dir = self.server.data_dir
        out = []
        for card in cards:
            if not isinstance(card, dict):
                continue
            card_id = card.get("id")
            if not isinstance(card_id, str):
                continue
            english = card.get("english") or ""
            has_english = False
            if isinstance(english, str) and english:
                try:
                    has_english = Path(english).is_file()
                except OSError:
                    has_english = False
            draft = _load_draft(data_dir, card_id) if _safe_id(card_id) else None
            out.append(
                {
                    "id": card_id,
                    "en": card.get("en") if isinstance(card.get("en"), str) else "",
                    "zh": card.get("zh") if isinstance(card.get("zh"), str) else "",
                    "type": card.get("type") if isinstance(card.get("type"), str) else "",
                    "set": card.get("set") if isinstance(card.get("set"), str) else "",
                    "tier": card.get("tier"),
                    "owner": card.get("owner") if isinstance(card.get("owner"), str) else "",
                    "hasZhImage": bool(card.get("hasZhImage")),
                    "imageStatus": card.get("imageStatus")
                    if isinstance(card.get("imageStatus"), str)
                    else "",
                    "hasEnglish": has_english,
                    "draft": _draft_view(draft, data_dir),
                }
            )
        self._send_json(200, {"cards": out})

    def _handle_image(self, path: str):
        parts = [p for p in path.split("/") if p != ""]
        if len(parts) != 3 or parts[0] != "image":
            raise ApiError(404, "not found")
        card_id = unquote(parts[1])
        kind = parts[2]
        if not _safe_id(card_id):
            raise ApiError(404, "not found")
        card = self.server.card_by_id(card_id)
        if card is None:
            raise ApiError(404, "not found")
        if kind == "current":
            raw_path = card.get("image")
            if not isinstance(raw_path, str) or not raw_path:
                raise ApiError(404, "not found")
            image_path = Path(raw_path)
        elif kind == "english":
            raw_path = card.get("english")
            if not isinstance(raw_path, str) or not raw_path:
                raise ApiError(404, "not found")
            image_path = Path(raw_path)
        elif kind == "draft":
            draft = _load_draft(self.server.data_dir, card_id)
            if not draft or not draft.get("image"):
                raise ApiError(404, "not found")
            image_path = self.server.data_dir / draft["image"]
            if image_path.resolve().parent != self.server.data_dir:
                raise ApiError(404, "not found")
        else:
            raise ApiError(404, "not found")
        if self.path.startswith("/api/"):
            raise ApiError(404, "not found")
        self._send_file(image_path)

    def _handle_export(self):
        cards = self.server.catalog()
        data_dir = self.server.data_dir
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as zf:
            seen = set()
            for card in cards:
                if not isinstance(card, dict):
                    continue
                card_id = card.get("id")
                if not isinstance(card_id, str) or not _safe_id(card_id):
                    continue
                draft = _load_draft(data_dir, card_id)
                if draft is None:
                    continue
                draft_path = _draft_file(data_dir, card_id)
                try:
                    draft_bytes = draft_path.read_bytes()
                except OSError:
                    continue
                zf.writestr(f"{card_id}.json", draft_bytes)
                seen.add(f"{card_id}.json")
                image_name = draft.get("image", "")
                if image_name:
                    image_path = data_dir / image_name
                    if image_path.is_file() and image_path.name not in seen:
                        zf.write(image_path, arcname=image_path.name)
                        seen.add(image_path.name)
        body = buffer.getvalue()
        self._send(
            200,
            body,
            "application/zip",
            {
                "Content-Disposition": 'attachment; filename="card-review-export.zip"',
            },
        )

    def _handle_save(self):
        self._check_save_guard()
        payload = self._read_json_body()
        card_id = payload.get("id")
        if not _safe_id(card_id):
            raise ApiError(400, "invalid card id")
        card = self.server.card_by_id(card_id)
        if card is None:
            raise ApiError(404, "unknown card id")

        name = payload.get("name")
        note = payload.get("note")
        confirmed = payload.get("confirmed")
        if not isinstance(name, str) or not isinstance(note, str):
            raise ApiError(400, "name and note must be strings")
        if not isinstance(confirmed, bool):
            raise ApiError(400, "confirmed must be a boolean")
        if len(name) > MAX_NAME_LEN:
            raise ApiError(400, "name is too long")
        if len(note) > MAX_NOTE_LEN:
            raise ApiError(400, "note is too long")

        has_image_data = "imageData" in payload
        image_data = payload.get("imageData")
        if has_image_data and image_data is not None:
            new_raw, new_ext = _decode_image_data_url(image_data)
        else:
            new_raw, new_ext = None, None

        data_dir = self.server.data_dir
        with self.server.lock:
            data_dir.mkdir(parents=True, exist_ok=True)
            existing = _load_draft(data_dir, card_id)
            if existing is not None:
                image_name = existing["image"]
                base_zh = existing.get("baseZh", "")
                base_sha = existing.get("baseImageSha256", "")
            else:
                image_name = ""
                base_zh = card.get("zh") if isinstance(card.get("zh"), str) else ""
                official = card.get("image")
                if isinstance(official, str) and official:
                    base_sha = _sha256_file(Path(official))
                else:
                    base_sha = ""

            new_image_path = None
            if has_image_data:
                if image_data is None:
                    image_name = ""
                else:
                    sha = _sha256_bytes(new_raw)
                    new_name = f"{card_id}-{sha}.{new_ext}"
                    image_path = data_dir / new_name
                    if image_path.resolve().parent != data_dir:
                        raise ApiError(400, "invalid image destination")
                    new_image_path = image_path
                    image_name = new_name

            if confirmed and not (name.strip() or note.strip() or image_name):
                raise ApiError(400, "cannot confirm a draft with no content")

            if new_image_path is not None:
                _atomic_write_bytes(new_image_path, new_raw)

            draft = {
                "id": card_id,
                "name": name,
                "note": note,
                "confirmed": confirmed,
                "image": image_name,
                "baseZh": base_zh,
                "baseImageSha256": base_sha,
            }
            body = json.dumps(draft, ensure_ascii=False, indent=2).encode("utf-8")
            _atomic_write_bytes(_draft_file(data_dir, card_id), body)
            view = _draft_view(draft, data_dir)
        self._send_json(200, {"ok": True, "draft": view})


def make_server(
    project: Path,
    data_dir: Path,
    port: int = 0,
    static_dir: Path | None = None,
) -> CardReviewServer:
    here = Path(__file__).resolve().parent
    return CardReviewServer(
        ("127.0.0.1", port),
        project=project,
        data_dir=data_dir,
        static_dir=static_dir or here,
    )


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Card Review local server")
    parser.add_argument("--no-open", action="store_true", help="do not open the browser")
    parser.add_argument("--port", type=int, default=0, help="loopback port (0 = auto)")
    parser.add_argument("--data-dir", default=None, help="draft storage directory")
    parser.add_argument("--project", default=None, help="project root for catalog build")
    parser.add_argument("--static-dir", default=None, help="directory with index.html/app.js/style.css")
    args = parser.parse_args(argv)

    if args.port < 0 or args.port > 65535:
        parser.error("port must be between 0 and 65535")

    here = Path(__file__).resolve()
    project = Path(args.project).resolve() if args.project else here.parents[2]
    data_dir = (
        Path(args.data_dir).resolve()
        if args.data_dir
        else (project.parent / "card-review").resolve()
    )
    static_dir = Path(args.static_dir).resolve() if args.static_dir else here.parent
    data_dir.mkdir(parents=True, exist_ok=True)

    try:
        httpd = make_server(project, data_dir, args.port, static_dir)
    except OSError as exc:
        print(f"Failed to bind 127.0.0.1:{args.port}: {exc}", file=sys.stderr)
        return 1

    url = f"http://127.0.0.1:{httpd.server_port}/"
    print(f"Card Review: {url}", flush=True)
    print(f"Drafts: {data_dir}", flush=True)
    if not args.no_open:
        webbrowser.open(url)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
