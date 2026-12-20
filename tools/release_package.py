#!/usr/bin/env python3
"""Local versioned release packaging and verification for Aeon's End.

Builds a release directory from the project runtime files plus bootstrap files
taken from an existing release. Default mode is a dry run: it validates inputs
and prints the plan without writing anything.

Usage:
    python release_package.py preview-11 --dry-run
    python release_package.py preview-11 --create
    python release_package.py preview-11 --verify

The version manifest is written outside the package:
    <releases>/<version>.manifest.json
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path

BOOTSTRAP_FILES = ("Play.bat", "launch.cjs")
SERVER_RUNTIME_FILES = (
    "authority.cjs",
    "decision-view.cjs",
    "match.cjs",
    "projection.cjs",
    "room-content.cjs",
    "rooms.cjs",
    "server.cjs",
)
RUNTIME_TREES = (
    ("site", "aeons-end-ui/dist", Path("site")),
    ("engine", "aeons-end-engine/dist", Path("aeons-end-engine") / "dist"),
    ("ws", "aeons-end-server/node_modules/ws", Path("aeons-end-server") / "node_modules" / "ws"),
)
VERSION_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")


class ReleaseError(RuntimeError):
    pass


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def is_test_path(rel: Path) -> bool:
    if any(part in {"tests", "__tests__"} for part in rel.parts[:-1]):
        return True
    return bool(re.search(r"\.(test|spec)\.", rel.name.lower()))


def validate_version(version: str) -> str:
    if not VERSION_RE.fullmatch(version) or ".." in version:
        raise ReleaseError(f"invalid version name: {version!r}")
    return version


def collect_tree(root: Path, dest_prefix: Path, excluded: list[Path]) -> dict[Path, Path]:
    if not root.is_dir():
        raise ReleaseError(f"source directory missing: {root}")
    collected: dict[Path, Path] = {}
    for path in sorted(root.rglob("*")):
        if not path.is_file():
            continue
        rel = path.relative_to(root)
        if is_test_path(rel):
            excluded.append(dest_prefix / rel)
            continue
        collected[dest_prefix / rel] = path
    return collected


def build_plan(
    project: Path,
    releases: Path,
    version: str,
    bootstrap_from: str,
) -> dict:
    project = project.resolve()
    releases = releases.resolve()
    validate_version(version)
    validate_version(bootstrap_from)

    bootstrap_root = releases / bootstrap_from
    if not bootstrap_root.is_dir():
        raise ReleaseError(f"bootstrap release missing: {bootstrap_root}")

    files: dict[Path, Path] = {}
    groups: dict[str, int] = {}

    bootstrap: dict[Path, Path] = {}
    for name in BOOTSTRAP_FILES:
        src = bootstrap_root / name
        if not src.is_file():
            raise ReleaseError(f"bootstrap file missing: {src}")
        bootstrap[Path(name)] = src
    files.update(bootstrap)
    groups["bootstrap"] = len(bootstrap)

    server: dict[Path, Path] = {}
    for name in SERVER_RUNTIME_FILES:
        src = project / "aeons-end-server" / name
        if not src.is_file():
            raise ReleaseError(f"server runtime file missing: {src}")
        server[Path("aeons-end-server") / name] = src
    files.update(server)
    groups["server"] = len(server)

    excluded: list[Path] = []
    for group, src_rel, dest_prefix in RUNTIME_TREES:
        tree = collect_tree(project / src_rel, dest_prefix, excluded)
        if not tree:
            raise ReleaseError(f"runtime tree is empty: {project / src_rel}")
        for rel, src in tree.items():
            if rel in files:
                raise ReleaseError(f"duplicate destination path: {rel}")
            files[rel] = src
        groups[group] = len(tree)

    if Path("aeons-end-server/room-content.cjs") not in files:
        raise ReleaseError("room-content.cjs is not in the package plan")
    if len(files) <= 900:
        raise ReleaseError(f"unexpectedly small package plan: {len(files)} files")

    final_checks = [(rel, src) for rel, src in files.items()]
    for rel, src in final_checks:
        if not src.is_file():
            raise ReleaseError(f"source file missing: {src} ({rel})")

    return {
        "version": version,
        "bootstrap_from": bootstrap_from,
        "project": project,
        "releases": releases,
        "bootstrap_root": bootstrap_root,
        "target": releases / version,
        "manifest": releases / f"{version}.manifest.json",
        "files": dict(sorted(files.items(), key=lambda item: item[0].as_posix())),
        "groups": groups,
        "excluded": sorted(excluded, key=lambda p: p.as_posix()),
    }


def ensure_target_absent(plan: dict) -> None:
    if plan["target"].exists():
        raise ReleaseError(f"target already exists (refusing to overwrite): {plan['target']}")
    if plan["manifest"].exists():
        raise ReleaseError(f"manifest already exists (refusing to overwrite): {plan['manifest']}")


def source_hashes(plan: dict) -> dict[Path, str]:
    return {rel: sha256_file(src) for rel, src in plan["files"].items()}


def print_plan_summary(plan: dict, hashes: dict[Path, str] | None = None) -> None:
    total_bytes = sum(src.stat().st_size for src in plan["files"].values())
    print(f"Version: {plan['version']}")
    print(f"Project: {plan['project']}")
    print(f"Bootstrap: {plan['bootstrap_root']}")
    for name in sorted(plan["groups"]):
        print(f"  {name}: {plan['groups'][name]}")
    print(f"Total files: {len(plan['files'])}")
    print(f"Total bytes: {total_bytes}")
    print(f"Tests excluded: {len(plan['excluded'])}")
    print("Includes room-content.cjs: yes")
    if hashes is not None:
        aggregate = hashlib.sha256()
        for rel, digest in hashes.items():
            aggregate.update(rel.as_posix().encode("utf-8"))
            aggregate.update(b"\0")
            aggregate.update(digest.encode("ascii"))
            aggregate.update(b"\n")
        print(f"Plan SHA-256: {aggregate.hexdigest()}")
    print(f"Target: {plan['target']}")
    print(f"Manifest (outside package): {plan['manifest']}")


def run_dry(plan: dict) -> None:
    ensure_target_absent(plan)
    hashes = source_hashes(plan)
    print_plan_summary(plan, hashes)
    print("Dry run OK: no files written.")


def build_manifest(plan: dict, hashes: dict[Path, str]) -> dict:
    files = {}
    for rel, digest in hashes.items():
        files[rel.as_posix()] = {
            "sha256": digest,
            "size": plan["files"][rel].stat().st_size,
        }
    return {
        "schema": 1,
        "version": plan["version"],
        "packageDir": plan["version"],
        "createdAt": datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "bootstrapFrom": plan["bootstrap_from"],
        "sources": {
            "project": plan["project"].as_posix(),
            "bootstrap": plan["bootstrap_root"].as_posix(),
        },
        "groups": plan["groups"],
        "fileCount": len(files),
        "totalBytes": sum(entry["size"] for entry in files.values()),
        "files": files,
    }


def run_create(plan: dict) -> None:
    ensure_target_absent(plan)
    hashes = source_hashes(plan)
    target = plan["target"]
    created = False
    try:
        target.mkdir(parents=False, exist_ok=False)
        created = True
        for rel, src in plan["files"].items():
            dest = target / rel
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dest)
            if sha256_file(dest) != hashes[rel]:
                raise ReleaseError(f"hash mismatch after copy: {rel}")
        manifest = build_manifest(plan, hashes)
        with plan["manifest"].open("x", encoding="utf-8", newline="\n") as handle:
            json.dump(manifest, handle, ensure_ascii=False, indent=2, sort_keys=False)
            handle.write("\n")
    except Exception:
        if created and target.exists():
            shutil.rmtree(target)
        raise
    print_plan_summary(plan, hashes)
    print(f"Created package: {target}")
    print(f"Wrote manifest: {plan['manifest']}")


def run_verify(plan: dict) -> None:
    target = plan["target"]
    manifest_path = plan["manifest"]
    if not target.is_dir():
        raise ReleaseError(f"package directory missing: {target}")
    if not manifest_path.is_file():
        raise ReleaseError(f"version manifest missing: {manifest_path}")

    expected = set(plan["files"])
    actual = {path.relative_to(target) for path in target.rglob("*") if path.is_file()}
    missing = sorted(expected - actual)
    extra = sorted(actual - expected)
    if missing or extra:
        details = []
        if missing:
            details.append(f"missing {len(missing)}: {', '.join(p.as_posix() for p in missing[:5])}")
        if extra:
            details.append(f"extra {len(extra)}: {', '.join(p.as_posix() for p in extra[:5])}")
        raise ReleaseError("package file set mismatch: " + "; ".join(details))

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if manifest.get("version") != plan["version"] or manifest.get("packageDir") != plan["version"]:
        raise ReleaseError("manifest version mismatch")
    manifest_files = manifest.get("files")
    if not isinstance(manifest_files, dict) or set(manifest_files) != {rel.as_posix() for rel in expected}:
        raise ReleaseError("manifest file set mismatch")

    for rel, src in plan["files"].items():
        key = rel.as_posix()
        src_digest = sha256_file(src)
        pkg_digest = sha256_file(target / rel)
        entry = manifest_files[key]
        if pkg_digest != src_digest:
            raise ReleaseError(f"package hash differs from source: {key}")
        if entry.get("sha256") != pkg_digest:
            raise ReleaseError(f"manifest hash mismatch: {key}")
        if entry.get("size") != (target / rel).stat().st_size:
            raise ReleaseError(f"manifest size mismatch: {key}")

    print_plan_summary(plan)
    print(f"Verified SHA-256: {len(expected)} files")
    print(f"Verified manifest: {manifest_path}")


def parse_args(argv: list[str]) -> argparse.Namespace:
    default_root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(
        description="Plan, create, or verify a versioned local release package.",
    )
    parser.add_argument("version", help="release version directory name, e.g. preview-11")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true", help="validate and print plan only (default)")
    mode.add_argument("--create", action="store_true", help="copy files and write external manifest")
    mode.add_argument("--verify", action="store_true", help="verify package and external manifest")
    parser.add_argument("--project", type=Path, default=default_root / "project", help="project source root")
    parser.add_argument("--releases", type=Path, default=default_root / "releases", help="releases root")
    parser.add_argument(
        "--bootstrap-from",
        default="preview-10",
        help="existing release directory providing Play.bat and launch.cjs",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(sys.argv[1:] if argv is None else argv)
    try:
        plan = build_plan(args.project, args.releases, args.version, args.bootstrap_from)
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
