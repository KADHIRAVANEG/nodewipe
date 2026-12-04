#!/usr/bin/env python3
"""Exercise nodewipe against disposable Docker resources through a scoped socket.

Run after `cargo build -p nodewipe --locked` with a local Docker Unix socket.
Only resources created by this process are exposed to nodewipe or deleted.
"""

import argparse
import contextlib
import http.client
import http.server
import json
import os
from pathlib import Path
import shutil
import socket
import socketserver
import subprocess
import tempfile
import tarfile
import threading
import uuid
from typing import Any


class DockerConnection(http.client.HTTPConnection):
    def __init__(self, socket_path: str) -> None:
        super().__init__("localhost", timeout=15)
        self.socket_path = socket_path

    def connect(self) -> None:
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect(self.socket_path)



def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--binary", type=Path, default=Path("target/debug/nodewipe"))
    parser.add_argument("--engine", choices=("docker", "podman"), default="docker")
    parser.add_argument("--socket", help="Actual engine Unix socket path")
    parser.add_argument("--provider", choices=("docker", "podman", "colima"), default="docker")
    args = parser.parse_args()

    def docker(*command: str, check: bool = True) -> subprocess.CompletedProcess[str]:
        result = subprocess.run([args.engine, *command], check=False, capture_output=True, text=True)
        if check and result.returncode:
            raise RuntimeError(f"{args.engine} {' '.join(command)} failed with {result.returncode}\n{result.stdout}\n{result.stderr}")
        return result

    binary = args.binary.resolve(strict=True)
    endpoint = f"unix://{args.socket}" if args.socket else docker("context", "inspect", "--format", "{{.Endpoints.docker.Host}}").stdout.strip()
    if args.engine == "docker" and not args.socket:
        endpoint = os.environ.get("DOCKER_HOST", endpoint)
    if not endpoint.startswith("unix://"):
        raise RuntimeError("This test requires a local Docker Unix socket")
    socket_path = endpoint.removeprefix("unix://")
    resources: dict[str, str] = {}
    mutations: list[str] = []
    rejected: list[str] = []
    observed: dict[str, Any] = {}
    run_id = uuid.uuid4().hex
    prefix = f"nodewipe-test-{run_id}"

    def request(method: str, path: str) -> tuple[int, bytes]:
        with contextlib.closing(DockerConnection(socket_path)) as connection:
            connection.request(method, path, headers={"Connection": "close"})
            response = connection.getresponse()
            return response.status, response.read()

    try:
        with tempfile.TemporaryDirectory(prefix="nodewipe-docker-test-") as directory:
            root = Path(directory)
            (root / "fixture").write_text(run_id)
            (root / "Dockerfile").write_text("FROM scratch\nCOPY fixture /fixture\n")
            if args.engine == "podman":
                # Import avoids nested build-container mounts when testing Podman in Docker.
                archive = root / "rootfs.tar"
                with tarfile.open(archive, "w") as tar:
                    tar.add(root / "fixture", arcname="fixture")
                image = docker("import", "--change", f"LABEL nodewipe.test={run_id}", str(archive)).stdout.strip().splitlines()[-1]
                image = image.removeprefix("sha256:")
                if len(image) == 64 and all(c in "0123456789abcdef" for c in image):
                    image = "sha256:" + image
            else:
                image = docker("build", "--quiet", "--label", f"nodewipe.test={run_id}", str(root)).stdout.strip().splitlines()[-1]
            if not image.startswith("sha256:"):
                raise RuntimeError(f"Unexpected image ID {image!r}")
            resources["image"] = image
            resources["anonymous"] = docker("volume", "create", "--label", f"nodewipe.test={run_id}").stdout.strip()
            resources["named"] = docker("volume", "create", "--label", f"nodewipe.test={run_id}", f"{prefix}-persistent").stdout.strip()

            class Handler(http.server.BaseHTTPRequestHandler):
                def log_message(self, format: str, *args: Any) -> None:
                    pass

                def handle_request(self) -> None:
                    path = self.path
                    unversioned = path
                    if path.startswith("/v1."):
                        unversioned = "/" + path.split("/", 2)[2]
                    if self.command == "GET" and unversioned in ("/_ping", "/version", "/system/df", "/containers/json?all=true", "/images/json?all=true"):
                        status, body = request("GET", path)
                        if unversioned == "/system/df" and status == 200:
                            payload = json.loads(body)
                            observed["df"] = payload
                            payload["Images"] = [item for item in payload.get("Images", []) if item["Id"] == resources["image"]]
                            payload["Volumes"] = [item for item in payload.get("Volumes", []) if item["Name"] in (resources["anonymous"], resources["named"])]
                            payload["BuildCache"] = []
                            payload["Containers"] = []
                            body = json.dumps(payload).encode()
                        elif unversioned == "/containers/json?all=true" and status == 200:
                            # Preserve reference safety information from the actual engine.
                            pass
                        elif unversioned == "/images/json?all=true" and status == 200:
                            payload = json.loads(body)
                            observed["images"] = payload
                            body = json.dumps([item for item in payload if item.get("Id") == resources["image"]]).encode()
                    elif self.command == "DELETE" and unversioned in (
                        f"/images/{resources['image']}?force=false&noprune=true",
                        f"/volumes/{resources['anonymous']}?force=false",
                    ):
                        mutations.append(f"{self.command} {path}")
                        status, body = request(self.command, path)
                        observed["delete_response"] = {"status": status, "body": body.decode(errors="replace")}
                    else:
                        rejected.append(f"{self.command} {path}")
                        status, body = 403, b'{"message":"request outside disposable resource scope"}'
                    self.send_response(status)
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)

                do_GET = handle_request
                do_DELETE = handle_request
                do_POST = handle_request

            proxy_path = str(root / "scoped.sock")
            with socketserver.UnixStreamServer(proxy_path, Handler) as server:
                server_thread = threading.Thread(target=server.serve_forever, daemon=True)
                server_thread.start()
                try:
                    common = [str(binary), "--json", "containers", "--provider", args.provider, "prune", "--volumes", "--socket", proxy_path]
                    preview = subprocess.run([*common, "--dry-run"], check=False, capture_output=True, text=True)
                    assert preview.returncode == 0, (preview.stdout, preview.stderr)
                    preview_report = json.loads(preview.stdout)[0]
                    assert mutations == [], "preview issued mutations"
                    eligible = {item["id"] for item in preview_report["targets"]}
                    expected = {resources["image"]} if args.engine == "podman" else {resources["image"], resources["anonymous"]}
                    assert eligible == expected, (eligible, preview_report, resources, observed)
                    execution = subprocess.run([*common, "--yes"], check=False, capture_output=True, text=True)
                    assert execution.returncode == 0, (execution.stdout, execution.stderr, mutations, rejected, observed.get("delete_response"))
                    report = json.loads(execution.stdout)[0]
                    assert report["pruned_items"] == len(expected), report
                    assert report["reclaimed_bytes"] == 0, report
                    assert report["errors"] == [], report
                    assert len(mutations) == len(expected), mutations
                    assert rejected == [], rejected
                    assert docker("volume", "inspect", resources["named"]).returncode == 0
                    assert (docker("volume", "inspect", resources["anonymous"], check=False).returncode == 0) == (args.engine == "podman")
                    assert docker("image", "inspect", resources["image"], check=False).returncode != 0
                    print(json.dumps({
                        "engine": docker("info", "--format", "{{.Version.Version}}" if args.engine == "podman" else "{{.ServerVersion}}").stdout.strip(),
                        "provider": args.provider,
                        "preview_targets": len(eligible),
                        "confirmed_removals": report["pruned_items"],
                        "reported_reclaimed_bytes": report["reclaimed_bytes"],
                        "named_volume_preserved": True,
                        "mutations": mutations,
                        "podman_available": shutil.which("podman") is not None,
                        "colima_available": shutil.which("colima") is not None,
                        "verdict": "PASS",
                    }, indent=2))
                finally:
                    server.shutdown()
                    server_thread.join(timeout=10)
    finally:
        # Cleanup is always limited to exact IDs recorded after successful creation.
        for key in ("anonymous", "named"):
            if key in resources:
                docker("volume", "rm", resources[key], check=False)
        if "image" in resources:
            docker("image", "rm", "--no-prune", resources["image"], check=False)


if __name__ == "__main__":
    main()
