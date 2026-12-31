"""Verify published Windows/macOS GUI installers on disposable native hosts."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import plistlib
import shutil
import subprocess
import sys
import time


class AccessibilityBlocked(RuntimeError):
    pass


def command(arguments, **options):
    return subprocess.run(
        list(map(str, arguments)), text=True, capture_output=True, timeout=180,
        **options,
    )


def require_success(result):
    if result.returncode not in (0, 3010):
        raise RuntimeError(f"Command failed ({result.returncode}): {result.stdout}\n{result.stderr}")
    return result


def wait_for(check, description, timeout=40):
    deadline = time.monotonic() + timeout
    last_error = ""
    while time.monotonic() < deadline:
        try:
            result = check()
            if result:
                return result
        except AccessibilityBlocked:
            raise
        except (RuntimeError, OSError) as error:
            last_error = str(error)
        time.sleep(0.5)
    raise RuntimeError(f"Timed out waiting for {description}: {last_error}")


def contents(directory):
    return {
        str(file.relative_to(directory)): hashlib.sha256(file.read_bytes()).hexdigest()
        for file in directory.rglob("*") if file.is_file()
    }


class NativeUI:
    def __init__(self, process, output):
        self.process = process
        self.output = output
        if sys.platform == "win32":
            self.helper = [
                "powershell.exe", "-NoProfile", "-STA", "-ExecutionPolicy", "Bypass",
                "-File", Path(__file__).with_name("windows.ps1"),
            ]
        else:
            self.helper = [Path(os.environ["RUNNER_TEMP"]) / "native-gui-accessibility"]

    def request(self, operation, **arguments):
        if self.process.poll() is not None:
            raise RuntimeError(f"GUI exited with {self.process.returncode}")
        payload = dict(operation=operation, process=self.process.pid, **arguments)
        result = command(self.helper, input=json.dumps(payload))
        try:
            response = json.loads(result.stdout.strip())
        except json.JSONDecodeError as error:
            raise RuntimeError(f"Accessibility helper failed: {result.stdout} {result.stderr}") from error
        with (self.output / "driver.log").open("a", encoding="utf-8") as log:
            log.write(json.dumps(dict(request=payload, response=response))[:3000] + "\n")
        if response.get("blocked"):
            raise AccessibilityBlocked(response["error"])
        if result.returncode or response.get("error"):
            raise RuntimeError(response.get("error", result.stderr))
        return response

    def press(self, identifier=None, name=None):
        return wait_for(
            lambda: self.request("press", identifier=identifier, name=name),
            f"control {identifier or name}",
        )

    def text(self):
        return self.request("all-text")["text"]


def recovery(binary, output):
    workspace = output / "workspace with spaces"
    artifact = workspace / "node_modules"
    (artifact / "nested").mkdir(parents=True)
    (workspace / "package.json").write_text("{}")
    (artifact / "empty").write_bytes(b"")
    (artifact / "nested/binary.dat").write_bytes(bytes(range(256)) * 256)
    (artifact / "nested/日本語.txt").write_text("Restore these exact contents.\n", encoding="utf-8")
    expected = contents(artifact)
    process = None
    with (output / "gui.log").open("w", encoding="utf-8") as log:
        try:
            process = subprocess.Popen([str(binary)], stdout=log, stderr=log)
            ui = NativeUI(process, output)
            wait_for(
                lambda: ui.request("set", identifier="root-input", name="Folder", value=str(workspace)),
                "editable folder control",
            )

            def scan_and_select():
                ui.press(identifier="scan-btn", name="Scan folder")
                wait_for(lambda: "1 artifacts" in ui.text(), "scan result")
                ui.press(name=f"Select {artifact}")

            scan_and_select()
            ui.press(identifier="archive-btn", name="Archive")
            wait_for(lambda: "Archive selected artifacts?" in ui.text(), "archive confirmation")
            guidance = ui.text()
            assert str(artifact) in guidance and "restore" in guidance.lower(), guidance
            assert contents(artifact) == expected
            ui.press(identifier="modal-cancel", name="Cancel")
            assert contents(artifact) == expected and not list(workspace.glob("*backup*"))

            ui.press(identifier="archive-btn", name="Archive")
            wait_for(lambda: "Archive selected artifacts?" in ui.text(), "archive confirmation")
            ui.press(identifier="modal-confirm", name="Archive then delete")
            wait_for(lambda: not artifact.exists(), "archive execution")
            backup = wait_for(lambda: next(workspace.glob("*backup*"), None), "backup")
            ui.press(identifier="restore-btn", name="Backups")
            # Snapshot restores rename the backup into place; compressed
            # restores retain it. Test collision refusal before either restore.
            artifact.mkdir()
            sentinel = artifact / "existing.txt"
            sentinel.write_bytes(b"Preserve this existing destination.")
            collision = contents(artifact)
            ui.press(name="Restore")
            wait_for(lambda: "refusing to restore" in ui.text().lower(), "overwrite refusal")
            assert contents(artifact) == collision and backup.exists()
            sentinel.unlink()
            artifact.rmdir()

            ui.press(name="Restore")
            wait_for(lambda: artifact.exists(), "restored directory")
            wait_for(lambda: contents(artifact) == expected, "restored file contents")
            wait_for(lambda: "Restored to" in ui.text(), "restore completion")

            ui.press(identifier="restore-close", name="Close")

            scan_and_select()
            ui.press(identifier="trash-btn", name="Move to Trash")
            wait_for(lambda: "Move artifacts to trash?" in ui.text(), "trash confirmation")
            ui.press(identifier="modal-confirm", name="Move to trash")
            wait_for(lambda: not artifact.exists(), "OS trash movement")
            if sys.platform == "win32":
                ui.request("recover-trash", path=str(artifact))
                wait_for(lambda: artifact.exists(), "Recycle Bin restoration")
            else:
                candidates = list((Path.home() / ".Trash").glob("node_modules*"))
                trashed = next((file for file in candidates if file.is_dir() and contents(file) == expected), None)
                assert trashed, "Expected fixture missing from macOS Trash"
                shutil.move(trashed, artifact)
            assert contents(artifact) == expected
            return {"status": "passed", "checks": [
                "scan", "recovery guidance", "cancellation", "archive", "GUI restore",
                "overwrite refusal", "OS trash", "trash recovery", "file contents",
            ]}
        except Exception:
            if process and process.poll() is None:
                try:
                    (output / "accessibility.json").write_text(
                        json.dumps(ui.request("all-text"), indent=2), encoding="utf-8"
                    )
                except (RuntimeError, OSError):
                    pass
            raise
        finally:
            if process and process.poll() is None:
                if sys.platform == "win32":
                    command(["taskkill", "/PID", process.pid, "/T", "/F"])
                else:
                    process.terminate()
                try:
                    process.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()


def verify(args):
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    assets = output / "assets"
    assets.mkdir()
    version = args.tag.removeprefix("v")
    names = {
        "msi": f"nodewipe_{version}_x64_en-US.msi",
        "nsis": f"nodewipe_{version}_x64-setup.exe",
        "dmg": f"nodewipe_{version}_aarch64.dmg",
    }
    asset = names[args.installer]
    require_success(command([
        "gh", "release", "download", args.tag, "--repo", "KADHIRAVANEG/nodewipe",
        "--dir", assets, "--pattern", "SHA256SUMS", "--pattern", asset,
    ]))
    manifest = (assets / "SHA256SUMS").read_text()
    expected = [line.split()[0] for line in manifest.splitlines() if line.split()[-1] == asset]
    assert len(expected) == 1
    assert hashlib.sha256((assets / asset).read_bytes()).hexdigest() == expected[0]
    report = {"version": version, "platform": platform.platform(), "installer": args.installer,
              "checksum": "passed", "installation": "pending", "gui_recovery": {"status": "pending"},
              "removal": "pending"}
    installed = False
    binary = None
    try:
        if args.installer == "dmg":
            assert platform.machine() == "arm64", "Release DMG requires Apple Silicon"
            mount = output / "mount"
            mount.mkdir()
            require_success(command(["hdiutil", "attach", assets / asset, "-nobrowse", "-readonly", "-mountpoint", mount]))
            try:
                source, = mount.glob("*.app")
                bundle = output / "installed" / source.name
                bundle.parent.mkdir()
                require_success(command(["ditto", source, bundle]))
            finally:
                require_success(command(["hdiutil", "detach", mount]))
            installed = True
            with (bundle / "Contents/Info.plist").open("rb") as handle:
                info = plistlib.load(handle)
            assert info["CFBundleShortVersionString"] == version, info
            binary = bundle / "Contents/MacOS" / info["CFBundleExecutable"]
        else:
            if args.installer == "msi":
                result = command(["msiexec.exe", "/i", assets / asset, "/qn", "/norestart",
                                  "/L*V", output / "install.log"])
                require_success(result)
                installed = True
                locations = [Path(os.environ["ProgramFiles"]) / "nodewipe"]
            else:
                destination = Path(os.environ["RUNNER_TEMP"]) / "nodewipe-native-app"
                require_success(command([assets / asset, "/S", f"/D={destination}"]))
                installed = True
                locations = [destination]
            binary = wait_for(
                lambda: next((file for location in locations for file in location.rglob("nodewipe-gui.exe")), None),
                "installed GUI executable",
            )
        assert binary.is_file(), binary
        report["installation"] = "passed"
        report["binary"] = str(binary)
        try:
            report["gui_recovery"] = recovery(binary, output)
        except AccessibilityBlocked as error:
            report["gui_recovery"] = {"status": "blocked", "reason": str(error)}
        except Exception as error:
            report["gui_recovery"] = {"status": "failed", "reason": str(error)}
    except Exception as error:
        report["error"] = str(error)
        if not installed:
            report["installation"] = "failed"
    finally:
        if installed:
            try:
                if args.installer == "dmg":
                    shutil.rmtree(bundle)
                    assert not bundle.exists()
                elif args.installer == "msi":
                    require_success(command(["msiexec.exe", "/x", assets / asset, "/qn", "/norestart",
                                             "/L*V", output / "uninstall.log"]))
                    assert not binary.exists()
                else:
                    uninstaller, = binary.parent.glob("*ninstall*.exe")
                    require_success(command([uninstaller, "/S"]))
                    wait_for(lambda: not binary.exists(), "uninstalled GUI executable")
                report["removal"] = "passed"
            except Exception as error:
                report["removal"] = "failed"
                report["removal_error"] = str(error)
        (output / "report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
        print(json.dumps(report, indent=2))
    if report.get("error") or report["removal"] != "passed" or report["gui_recovery"]["status"] != "passed":
        return 1
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tag", required=True)
    parser.add_argument("--installer", choices=["msi", "nsis", "dmg"], required=True)
    parser.add_argument("--output", type=Path, required=True)
    raise SystemExit(verify(parser.parse_args()))
