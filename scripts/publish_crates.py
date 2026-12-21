"""Resume publication of the workspace crates using the public crates.io API."""
import json
import os
from pathlib import Path
import subprocess
import time
import tomllib
import urllib.error
import urllib.request

REGISTRY = "https://crates.io/api/v1/crates"


def is_published(package, version):
    request = urllib.request.Request(
        f"{REGISTRY}/{package}/{version}",
        headers={"User-Agent": "nodewipe-release (github.com/KADHIRAVANEG/nodewipe)"},
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            data = json.load(response)["version"]
    except urllib.error.HTTPError as error:
        error.close()
        if error.code == 404:
            return False
        raise
    if data["num"] != version or data["yanked"]:
        raise RuntimeError(f"{package} registry version is mismatched or yanked")
    return True


def publish(package, version):
    if is_published(package, version):
        print(f"{package} {version} is already published; skipping")
        return
    result = subprocess.run(["cargo", "publish", "--locked", "--package", package])
    # A concurrent publisher or a lost publish response can leave the version live.
    for attempt in range(12):
        if is_published(package, version):
            print(f"{package} {version} is available")
            return
        if result.returncode:
            raise RuntimeError(f"cargo publish failed for {package} ({result.returncode})")
        if attempt < 11:
            time.sleep(5)
    raise RuntimeError(f"{package} {version} was submitted but is not visible; retry later")


def main():
    if not os.environ.get("CARGO_REGISTRY_TOKEN"):
        raise RuntimeError("CARGO_REGISTRY_TOKEN is required")
    root = Path(__file__).resolve().parents[1]
    version = tomllib.loads((root / "Cargo.toml").read_text())["workspace"]["package"]["version"]
    os.chdir(root)
    for package in ("nodewipe-core", "nodewipe"):
        publish(package, version)


if __name__ == "__main__":
    main()
