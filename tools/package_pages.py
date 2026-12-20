#!/usr/bin/env python3
"""Package the GitHub Pages static build (dist-pages) into a directory, ZIP and manifest.

Usage:
    python package_pages.py preview-13 --dry-run
    python package_pages.py preview-13 --create
    python package_pages.py preview-13 --verify
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from package_platform import write_zip  # noqa: E402
from release_package import ReleaseError, sha256_file, validate_version  # noqa: E402

REQUIRED_FILES = ("index.html", ".nojekyll", "version.json", "favicon.svg")
FORBIDDEN_FILES = ("_headers", "vercel.json")


def build_plan(project: Path, releases: Path, version: str) -> dict:
    validate_version(version)
    project = project.resolve()
    releases = releases.resolve()
    source = project / "aeons-end-ui" / "dist-pages"
    if not source.is_dir():
        raise ReleaseError(f"pages build output missing: {source} (run: npm --prefix aeons-end-ui run build:pages)")
    files = {p.relative_to(source): p for p in sorted(source.rglob("*")) if p.is_file()}
    for required in REQUIRED_FILES:
        if Path(required) not in files:
            raise ReleaseError(f"required pages file missing: {required}")
    for forbidden in FORBIDDEN_FILES:
        if Path(forbidden) in files:
            raise ReleaseError(f"platform config must not be packaged for Pages: {forbidden}")
    return {
        "version": version,
        "project": project,
        "source": source,
        "target": releases / f"{version}-pages",
        "zip": releases / f"{version}-pages.zip",
        "manifest": releases / f"{version}-pages.manifest.json",
        "files": files,
    }


def ensure_absent(plan: dict) -> None:
    for key in ("target", "zip", "manifest"):
        if plan[key].exists():
            raise ReleaseError(f"target already exists (refusing to overwrite): {plan[key]}")


def aggregate_hash(hashes: dict[Path, str]) -> str:
    aggregate = hashlib.sha256()
    for rel in sorted(hashes, key=lambda p: p.as_posix()):
        aggregate.update(rel.as_posix().encode("utf-8"))
        aggregate.update(b"\0")
        aggregate.update(hashes[rel].encode("ascii"))
        aggregate.update(b"\n")
    return aggregate.hexdigest()


def build_manifest(plan: dict, hashes: dict[Path, str]) -> dict:
    files = {
        rel.as_posix(): {"sha256": digest, "size": plan["files"][rel].stat().st_size}
        for rel, digest in sorted(hashes.items(), key=lambda item: item[0].as_posix())
    }
    return {
        "schema": 1,
        "kind": "pages",
        "version": plan["version"],
        "packageDir": plan["target"].name,
        "createdAt": datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "sources": {"project": plan["project"].as_posix(), "static": plan["source"].as_posix()},
        "groups": {"pages": len(files)},
        "excluded": {},
        "fileCount": len(files),
        "totalBytes": sum(entry["size"] for entry in files.values()),
        "files": files,
        "zip": {"name": plan["zip"].name, "sha256": None, "size": None},
    }


def run_create(plan: dict) -> None:
    ensure_absent(plan)
    hashes = {rel: sha256_file(src) for rel, src in plan["files"].items()}
    created: list[Path] = []
    try:
        target = plan["target"]
        target.mkdir(parents=False, exist_ok=False)
        created.append(target)
        for rel, src in plan["files"].items():
            dest = target / rel
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dest)
            if sha256_file(dest) != hashes[rel]:
                raise ReleaseError(f"hash mismatch after copy: {rel}")
        manifest = build_manifest(plan, hashes)
        write_zip(plan["zip"], target, plan["files"])
        created.append(plan["zip"])
        manifest["zip"] = {
            "name": plan["zip"].name,
            "sha256": sha256_file(plan["zip"]),
            "size": plan["zip"].stat().st_size,
        }
        with plan["manifest"].open("x", encoding="utf-8", newline="\n") as handle:
            json.dump(manifest, handle, ensure_ascii=False, indent=2)
            handle.write("\n")
        created.append(plan["manifest"])
    except Exception:
        for path in reversed(created):
            if path.is_dir():
                shutil.rmtree(path, ignore_errors=True)
            elif path.exists():
                path.unlink()
        raise
    print(f"Created {plan['target']} ({len(hashes)} files, {sum(e.stat().st_size for e in plan['files'].values())} bytes)")
    print(f"Plan SHA-256: {aggregate_hash(hashes)}")
    print(f"ZIP SHA-256: {manifest['zip']['sha256']}")
    print(f"Manifest: {plan['manifest']}")


def run_verify(plan: dict) -> None:
    target = plan["target"]
    if not target.is_dir() or not plan["manifest"].is_file() or not plan["zip"].is_file():
        raise ReleaseError("pages package, ZIP or manifest missing")
    expected = {rel.as_posix() for rel in plan["files"]}
    actual = {p.relative_to(target).as_posix() for p in target.rglob("*") if p.is_file()}
    if expected != actual:
        raise ReleaseError("pages package file set differs from source")
    manifest = json.loads(plan["manifest"].read_text(encoding="utf-8"))
    if manifest.get("kind") != "pages" or manifest.get("version") != plan["version"]:
        raise ReleaseError("pages manifest identity mismatch")
    hashes = {}
    for rel, src in plan["files"].items():
        key = rel.as_posix()
        digest = sha256_file(target / rel)
        hashes[rel] = sha256_file(src)
        if digest != hashes[rel] or manifest["files"][key]["sha256"] != digest:
            raise ReleaseError(f"pages hash mismatch: {key}")
    zip_digest = sha256_file(plan["zip"])
    if manifest["zip"]["sha256"] != zip_digest:
        raise ReleaseError("pages ZIP SHA-256 differs from manifest")
    with zipfile.ZipFile(plan["zip"]) as zf:
        names = sorted(n for n in zf.namelist() if not n.endswith("/"))
        if names != sorted(expected):
            raise ReleaseError("pages ZIP file set mismatch")
        for rel in plan["files"]:
            if hashlib.sha256(zf.read(rel.as_posix())).hexdigest() != hashes[rel]:
                raise ReleaseError(f"pages ZIP entry hash mismatch: {rel.as_posix()}")
    print(f"Verified {len(expected)} files, Plan SHA-256: {aggregate_hash(hashes)}, ZIP SHA-256: {zip_digest}")


def run_dry(plan: dict) -> None:
    ensure_absent(plan)
    hashes = {rel: sha256_file(src) for rel, src in plan["files"].items()}
    print(f"Pages version: {plan['version']}")
    print(f"Files: {len(hashes)}")
    print(f"Total bytes: {sum(src.stat().st_size for src in plan['files'].values())}")
    print(f"Plan SHA-256: {aggregate_hash(hashes)}")
    print(f"Target: {plan['target']}")
    print(f"ZIP: {plan['zip']}")
    print(f"Manifest: {plan['manifest']}")
    print("Dry run OK: no files written.")


def main(argv: list[str] | None = None) -> int:
    default_root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description="Package GitHub Pages static build.")
    parser.add_argument("version", nargs="?", default="preview-13")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true")
    mode.add_argument("--create", action="store_true")
    mode.add_argument("--verify", action="store_true")
    parser.add_argument("--project", type=Path, default=default_root / "project")
    parser.add_argument("--releases", type=Path, default=default_root / "releases")
    args = parser.parse_args(sys.argv[1:] if argv is None else argv)
    try:
        plan = build_plan(args.project, args.releases, args.version)
        if args.create:
            run_create(plan)
        elif args.verify:
            run_verify(plan)
        else:
            run_dry(plan)
    except ReleaseError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
