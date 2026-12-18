"""Verify downloaded release assets and refresh package manifests before publication."""
import argparse
import hashlib
import json
from pathlib import Path
import re

ASSETS = (
    "nodewipe-linux-x86_64",
    "nodewipe-linux-aarch64",
    "nodewipe-macos-x86_64",
    "nodewipe-macos-aarch64",
    "nodewipe-windows-x86_64.exe",
)


def prepare_release(root: Path, assets: Path, tag: str) -> None:
    if not re.fullmatch(r"v\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?", tag):
        raise ValueError("invalid release tag")
    version = tag[1:]
    hashes = {}
    for line in (assets / "SHA256SUMS").read_text().splitlines():
        match = re.fullmatch(r"([a-fA-F0-9]{64}) [ *]([^/\\]+)", line)
        if not match:
            raise ValueError("malformed checksum entry")
        digest, name = match.groups()
        if name in hashes:
            raise ValueError(f"duplicate checksum for {name}")
        source = assets / name
        if not source.is_file() or source.is_symlink():
            raise ValueError(f"missing regular release asset {name}")
        if hashlib.sha256(source.read_bytes()).hexdigest() != digest.lower():
            raise ValueError(f"checksum mismatch for {name}")
        hashes[name] = digest.lower()
    for name in ASSETS:
        if name not in hashes:
            raise ValueError(f"missing checksum for {name}")

    formula = root / "packaging/homebrew/Formula/nodewipe.rb"
    text = formula.read_text()
    text = re.sub(r'version "[^"]+"', f'version "{version}"', text)
    for name in ASSETS:
        text = re.sub(r'(url "[^"\n]*/' + re.escape(name) + r'"\s+sha256 ")[^"]+("?)',
                      lambda match: match[1] + hashes[name] + match[2], text)
    formula.write_text(text)

    scoop = root / "packaging/scoop/nodewipe.json"
    data = json.loads(scoop.read_text())
    data["version"] = version
    data["architecture"]["64bit"]["url"] = (
        f"https://github.com/KADHIRAVANEG/nodewipe/releases/download/{tag}/"
        "nodewipe-windows-x86_64.exe#/nodewipe.exe"
    )
    data["architecture"]["64bit"]["hash"] = hashes[ASSETS[4]]
    scoop.write_text(json.dumps(data, indent=4) + "\n")

    for name in ("KADHIRAVANEG.nodewipe.yaml",
                 "KADHIRAVANEG.nodewipe.installer.yaml",
                 "KADHIRAVANEG.nodewipe.locale.en-US.yaml"):
        winget = root / "packaging/winget" / name
        text = winget.read_text()
        text = re.sub(r"(?m)^PackageVersion: .+$", f"PackageVersion: {version}", text)
        text = re.sub(r"/releases/download/v[^/]+/", f"/releases/download/{tag}/", text)
        text = re.sub(r"InstallerSha256: [a-fA-F0-9]+", f"InstallerSha256: {hashes[ASSETS[4]]}", text)
        winget.write_text(text)

    aur = root / "packaging/aur/PKGBUILD"
    text = re.sub(r"(?m)^pkgver=.+$", f"pkgver={version}", aur.read_text())
    text = re.sub(r"sha256sums=\('[^']+'\)", f"sha256sums=('{hashes[ASSETS[0]]}')", text)
    aur.write_text(text)
    srcinfo = root / "packaging/aur/.SRCINFO"
    text = re.sub(r"(?m)^(\s*pkgver = ).+$", lambda m: m[1] + version, srcinfo.read_text())
    text = re.sub(r"nodewipe-[^\s:]+::", f"nodewipe-{version}::", text)
    text = re.sub(r"/releases/download/v[^/]+/", f"/releases/download/{tag}/", text)
    text = re.sub(r"(?m)^(\s*sha256sums = ).+$", lambda m: m[1] + hashes[ASSETS[0]], text)
    srcinfo.write_text(text)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path("."))
    parser.add_argument("--assets", type=Path, required=True)
    parser.add_argument("--tag", required=True)
    args = parser.parse_args()
    prepare_release(args.root, args.assets, args.tag)
