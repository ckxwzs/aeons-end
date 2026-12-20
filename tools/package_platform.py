#!/usr/bin/env python3
"""Platform release packaging for Aeon's End preview-13+.

Packages project/launcher bootstrap files (Play.bat, launch.cjs, README.md) with
all runtime dependencies, and separately packages the standalone static site as
a directory, ZIP, and SHA-256 manifest. Default mode is a dry run.

Usage:
    python package_platform.py preview-13 --dry-run
    python package_platform.py preview-13 --create
    python package_platform.py preview-13 --verify
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from release_package import ReleaseError, sha256_file, validate_version  # noqa: E402

LAUNCHER_RUNTIME_FILES = ("Play.bat", "launch.cjs", "README.md")
SERVER_REQUIRED_FILES = (
    "authority.cjs",
    "decision-view.cjs",
    "match.cjs",
    "net-policy.cjs",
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
STATIC_SOURCE = "aeons-end-ui/dist-static"
SENSITIVE_NAME_RE = re.compile(
    r"^(\.env(\..+)?|\.git|credentials?(\..+)?|secrets?(\..+)?|id_rsa|id_ed25519)$|\.(pem|key|p12|pfx|log)$",
    re.I,
)


def is_excluded(rel: Path) -> str | None:
    lower = rel.as_posix().lower()
    if any(part.lower() in {"tests", "__tests__", "test-results", "playwright-report"} for part in rel.parts[:-1]):
        return "test"
    if re.search(r"\.(test|spec)\.", rel.name.lower()):
        return "test"
    if SENSITIVE_NAME_RE.search(rel.name):
        return "sensitive"
    if rel.suffix == ".map" or rel.name.endswith(".d.ts"):
        return "source"
    if rel.suffix.lower() in {".ts", ".tsx", ".vue"}:
        return "source"
    return None


def collect_tree(root: Path, dest_prefix: Path, excluded: dict[str, int]) -> dict[Path, Path]:
    if not root.is_dir():
        raise ReleaseError(f"source directory missing: {root}")
    collected: dict[Path, Path] = {}
    for path in sorted(root.rglob("*")):
        if not path.is_file():
            continue
        rel = path.relative_to(root)
        reason = is_excluded(rel)
        if reason:
            excluded[reason] = excluded.get(reason, 0) + 1
            continue
        collected[dest_prefix / rel] = path
    return collected


def add_tree(files: dict[Path, Path], group: str, root: Path, dest_prefix: Path, groups: dict[str, int], excluded: dict[str, int]) -> None:
    tree = collect_tree(root, dest_prefix, excluded)
    if not tree:
        raise ReleaseError(f"runtime tree is empty: {root}")
    for rel, src in tree.items():
        if rel in files:
            raise ReleaseError(f"duplicate destination path: {rel}")
        files[rel] = src
    groups[group] = len(tree)


def build_main_plan(project: Path, releases: Path, version: str) -> dict:
    validate_version(version)
    project = project.resolve()
    releases = releases.resolve()

    launcher_root = project / "launcher"
    if not launcher_root.is_dir():
        raise ReleaseError(f"launcher directory missing: {launcher_root}")

    files: dict[Path, Path] = {}
    groups: dict[str, int] = {}
    excluded: dict[str, int] = {}

    launcher: dict[Path, Path] = {}
    for name in LAUNCHER_RUNTIME_FILES:
        src = launcher_root / name
        if not src.is_file():
            raise ReleaseError(f"launcher file missing: {src}")
        launcher[Path(name)] = src
    files.update(launcher)
    groups["launcher"] = len(launcher)

    server_root = project / "aeons-end-server"
    server: dict[Path, Path] = {}
    for path in sorted(server_root.iterdir()):
        if not path.is_file():
            continue
        rel = Path(path.name)
        reason = is_excluded(rel)
        if reason:
            excluded[reason] = excluded.get(reason, 0) + 1
            continue
        if path.suffix.lower() in {".cjs", ".js", ".mjs"}:
            server[Path("aeons-end-server") / rel] = path
    for name in SERVER_REQUIRED_FILES:
        if Path("aeons-end-server") / name not in server:
            raise ReleaseError(f"required server runtime file missing: {server_root / name}")
    files.update(server)
    groups["server"] = len(server)

    for group, src_rel, dest_prefix in RUNTIME_TREES:
        add_tree(files, group, project / src_rel, dest_prefix, groups, excluded)

    for rel, src in files.items():
        if not src.is_file():
            raise ReleaseError(f"source file missing: {src} ({rel})")

    target = releases / version
    manifest = releases / f"{version}.platform.manifest.json"
    return {
        "kind": "platform",
        "version": version,
        "project": project,
        "releases": releases,
        "target": target,
        "manifest": manifest,
        "files": dict(sorted(files.items(), key=lambda item: item[0].as_posix())),
        "groups": groups,
        "excluded": excluded,
    }


def build_static_plan(project: Path, releases: Path, version: str) -> dict:
    validate_version(version)
    project = project.resolve()
    releases = releases.resolve()
    source = project / STATIC_SOURCE
    if not source.is_dir():
        raise ReleaseError(f"static build output missing: {source} (run: npm --prefix aeons-end-ui run build:static)")
    excluded: dict[str, int] = {}
    tree = collect_tree(source, Path(), excluded)
    if Path("index.html") not in tree:
        raise ReleaseError(f"static site index.html missing in {source}")
    for required in ("version.json", "_headers", "vercel.json"):
        if Path(required) not in tree:
            raise ReleaseError(f"required static file missing: {required}")
    target = releases / f"{version}-static"
    zpath = releases / f"{version}-static.zip"
    return {
        "kind": "static",
        "version": version,
        "project": project,
        "releases": releases,
        "source": source,
        "target": target,
        "zip": zpath,
        "manifest": releases / f"{version}-static.manifest.json",
        "files": dict(sorted(tree.items(), key=lambda item: item[0].as_posix())),
        "groups": {"static": len(tree)},
        "excluded": excluded,
    }


def ensure_absent(plan: dict) -> None:
    for key in ("target", "zip", "manifest"):
        path = plan.get(key)
        if path is not None and path.exists():
            raise ReleaseError(f"target already exists (refusing to overwrite): {path}")


def build_manifest(plan: dict, hashes: dict[Path, str]) -> dict:
    files = {
        rel.as_posix(): {"sha256": digest, "size": plan["files"][rel].stat().st_size}
        for rel, digest in hashes.items()
    }
    manifest = {
        "schema": 1,
        "kind": plan["kind"],
        "version": plan["version"],
        "packageDir": plan["target"].name,
        "createdAt": datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "sources": {"project": plan["project"].as_posix()},
        "groups": plan["groups"],
        "excluded": plan["excluded"],
        "fileCount": len(files),
        "totalBytes": sum(entry["size"] for entry in files.values()),
        "files": files,
    }
    if plan["kind"] == "static":
        manifest["sources"]["static"] = plan["source"].as_posix()
        manifest["zip"] = {"name": plan["zip"].name, "sha256": None, "size": None}
    return manifest


def aggregate_hash(hashes: dict[Path, str]) -> str:
    aggregate = hashlib.sha256()
    for rel, digest in hashes.items():
        aggregate.update(rel.as_posix().encode("utf-8"))
        aggregate.update(b"\0")
        aggregate.update(digest.encode("ascii"))
        aggregate.update(b"\n")
    return aggregate.hexdigest()


def print_summary(plan: dict, hashes: dict[Path, str] | None = None) -> None:
    total_bytes = sum(src.stat().st_size for src in plan["files"].values())
    print(f"[{plan['kind']}] Version: {plan['version']}")
    for name in sorted(plan["groups"]):
        print(f"  {name}: {plan['groups'][name]}")
    print(f"Total files: {len(plan['files'])}")
    print(f"Total bytes: {total_bytes}")
    print(f"Excluded: {plan['excluded']}")
    if plan["kind"] == "platform":
        print("Includes launcher README.md + server net-policy.cjs: yes")
    if hashes is not None:
        print(f"Plan SHA-256: {aggregate_hash(hashes)}")
    print(f"Target: {plan['target']}")
    if plan.get("zip"):
        print(f"ZIP: {plan['zip']}")
    print(f"Manifest: {plan['manifest']}")


def write_zip(zpath: Path, target: Path, files: dict[Path, Path]) -> None:
    with zipfile.ZipFile(zpath, "x", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for rel in sorted(files, key=lambda p: p.as_posix()):
            info = zipfile.ZipInfo(rel.as_posix(), date_time=(1980, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o100644 << 16
            zf.writestr(info, (target / rel).read_bytes())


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
        if plan["kind"] == "static":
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
    print_summary(plan, hashes)
    if plan.get("zip"):
        print(f"ZIP SHA-256: {sha256_file(plan['zip'])}")
    print("Created.")


def verify_tree(plan: dict, hashes: dict[Path, str]) -> None:
    target = plan["target"]
    manifest_path = plan["manifest"]
    if not target.is_dir():
        raise ReleaseError(f"package directory missing: {target}")
    if not manifest_path.is_file():
        raise ReleaseError(f"manifest missing: {manifest_path}")
    expected = set(plan["files"])
    actual = {p.relative_to(target) for p in target.rglob("*") if p.is_file()}
    if expected != actual:
        raise ReleaseError(
            "file set mismatch: missing="
            + ", ".join(sorted(p.as_posix() for p in expected - actual)[:5])
            + " extra="
            + ", ".join(sorted(p.as_posix() for p in actual - expected)[:5])
        )
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if manifest.get("kind") != plan["kind"] or manifest.get("version") != plan["version"]:
        raise ReleaseError("manifest identity mismatch")
    mfiles = manifest.get("files")
    if not isinstance(mfiles, dict) or set(mfiles) != {rel.as_posix() for rel in expected}:
        raise ReleaseError("manifest file set mismatch")
    for rel, src in plan["files"].items():
        key = rel.as_posix()
        pkg_digest = sha256_file(target / rel)
        if pkg_digest != sha256_file(src):
            raise ReleaseError(f"package hash differs from source: {key}")
        if mfiles[key].get("sha256") != pkg_digest or mfiles[key].get("size") != (target / rel).stat().st_size:
            raise ReleaseError(f"manifest mismatch: {key}")
    if plan["kind"] == "static":
        zpath = plan["zip"]
        if not zpath.is_file():
            raise ReleaseError(f"ZIP missing: {zpath}")
        zip_digest = sha256_file(zpath)
        if manifest.get("zip", {}).get("sha256") != zip_digest:
            raise ReleaseError("ZIP SHA-256 differs from manifest")
        with zipfile.ZipFile(zpath) as zf:
            names = sorted(n for n in zf.namelist() if not n.endswith("/"))
            if names != sorted(rel.as_posix() for rel in expected):
                raise ReleaseError("ZIP file set mismatch")
            for rel in expected:
                if hashlib.sha256(zf.read(rel.as_posix())).hexdigest() != hashes[rel]:
                    raise ReleaseError(f"ZIP entry hash mismatch: {rel.as_posix()}")
        print(f"Verified ZIP SHA-256: {zip_digest}")


def run_verify(plan: dict) -> None:
    hashes = {rel: sha256_file(src) for rel, src in plan["files"].items()}
    verify_tree(plan, hashes)
    print_summary(plan)
    print(f"Verified SHA-256: {len(hashes)} files")


def parse_args(argv: list[str]) -> argparse.Namespace:
    default_root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description="Package platform release and standalone static site.")
    parser.add_argument("version", help="release version, e.g. preview-13")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true", help="validate and print plan only (default)")
    mode.add_argument("--create", action="store_true", help="write package, static ZIP and manifests")
    mode.add_argument("--verify", action="store_true", help="verify package directories, ZIP and SHA-256")
    parser.add_argument("--project", type=Path, default=default_root / "project")
    parser.add_argument("--releases", type=Path, default=default_root / "releases")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(sys.argv[1:] if argv is None else argv)
    try:
        validate_version(args.version)
        main_plan = build_main_plan(args.project, args.releases, args.version)
        static_plan = None
        static_error = None
        try:
            static_plan = build_static_plan(args.project, args.releases, args.version)
        except ReleaseError as exc:
            static_error = exc
        if args.create and static_plan is None:
            raise static_error
        for plan in (main_plan, static_plan):
            if plan is None:
                continue
            if args.create:
                run_create(plan)
            elif args.verify:
                run_verify(plan)
            else:
                ensure_absent(plan)
                hashes = {rel: sha256_file(src) for rel, src in plan["files"].items()}
                print_summary(plan, hashes)
        if args.dry_run or not (args.create or args.verify):
            if static_plan is None:
                print(f"[static] BLOCKED: {static_error}")
                print("Dry run OK for platform package; static site not packaged until build exists.")
            else:
                print("Dry run OK: no files written.")
    except ReleaseError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
