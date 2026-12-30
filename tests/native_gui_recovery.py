"""Linux native GUI recovery check using GTK accessibility and disposable files.

Run with the verified packaged GUI executable:
    python3 tests/native_gui_recovery.py /path/to/nodewipe-gui

Requires PyGObject, the Atspi 2.0 typelib, and a running desktop session.
No Tauri commands are mocked.
"""
import argparse
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from urllib.parse import unquote

import gi

gi.require_version("Atspi", "2.0")
from gi.repository import Atspi, GLib


def wait_for(check, description, timeout=30):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        result = check()
        if result:
            return result
        time.sleep(0.25)
    raise AssertionError(f"Timed out waiting for {description}")


def descendants(node):
    yield node
    for index in range(node.get_child_count()):
        child = node.get_child_at_index(index)
        if child:
            yield from descendants(child)


class NativeWindow:
    def __init__(self, process):
        desktop = Atspi.get_desktop(0)

        def application():
            if process.poll() is not None:
                raise AssertionError(f"GUI exited with status {process.returncode}")
            return next(
                (desktop.get_child_at_index(index)
                 for index in range(desktop.get_child_count())
                 if desktop.get_child_at_index(index).get_process_id() == process.pid),
                None,
            )

        self.application = wait_for(application, "native accessibility application")

    def find(self, identifier=None, name=None, role=None):
        try:
            return next(
                (node for node in descendants(self.application)
                 if (identifier is None or node.get_attributes().get("id") == identifier)
                 and (name is None or node.get_name() == name)
                 and (role is None or node.get_role_name() == role)),
                None,
            )
        except GLib.Error:
            return None

    def element(self, **selector):
        return wait_for(lambda: self.find(**selector), str(selector))

    def click(self, **selector):
        node = self.element(**selector)
        action = node.get_action_iface()
        assert action and action.get_n_actions(), f"Control has no action: {selector}"
        assert action.do_action(0), f"Control rejected action: {selector}"

    def text(self, identifier):
        node = self.find(identifier=identifier)
        if node is None:
            return ""
        text = node.get_text_iface()
        return Atspi.Text.get_text(node, 0, -1) if text else node.get_name()

    def all_text(self):
        try:
            parts = []
            for node in descendants(self.application):
                parts.append(node.get_name())
                if node.get_text_iface():
                    parts.append(Atspi.Text.get_text(node, 0, -1))
            return "\n".join(parts)
        except GLib.Error:
            return ""


def contents(directory):
    return {
        str(file.relative_to(directory)): file.read_bytes()
        for file in directory.rglob("*") if file.is_file()
    }


def verify(binary):
    with tempfile.TemporaryDirectory(prefix="nodewipe-native-gui-") as temporary:
        root = Path(temporary).resolve()
        project = root / "workspace 日本語"
        artifact = project / "node_modules"
        nested = artifact / "nested"
        nested.mkdir(parents=True)
        (project / "package.json").write_text("{}")
        (artifact / "empty").write_bytes(b"")
        (nested / "binary.dat").write_bytes(bytes(range(256)) * 256)
        (nested / "日本語.txt").write_text("Recover the original contents.\n")
        expected = contents(artifact)
        data = root / "data"
        environment = dict(
            os.environ,
            HOME=str(project),
            XDG_CONFIG_HOME=str(root / "config"),
            XDG_DATA_HOME=str(data),
            GDK_BACKEND="x11",
            NO_AT_BRIDGE="0",
            GTK_A11Y="always",
            WEBKIT_DISABLE_DMABUF_RENDERER="1",
            LIBGL_ALWAYS_SOFTWARE="1",
        )
        with (root / "gui.log").open("w") as log:
            process = subprocess.Popen(
                [str(binary)], env=environment, stdout=log, stderr=log,
                start_new_session=True,
            )
            try:
                window = NativeWindow(process)
                wait_for(lambda: window.text("root-input") == str(project), "isolated home folder")

                def scan_and_select():
                    window.click(identifier="scan-btn")
                    wait_for(lambda: "1 artifacts" in window.text("summary"), "scan result")
                    window.click(name=f"Select {artifact}", role="check box")

                scan_and_select()
                window.click(identifier="archive-btn")
                wait_for(lambda: "Archive selected" in window.text("modal-title"), "archive confirmation")
                guidance = window.text("modal-body")
                assert str(artifact) in guidance and "restore" in guidance.lower(), guidance
                assert contents(artifact) == expected
                window.click(identifier="modal-cancel")
                assert contents(artifact) == expected
                assert not list(project.glob("*backup*"))
                print("PASS: native scan, reviewed recovery guidance, and cancellation", flush=True)

                window.click(identifier="archive-btn")
                wait_for(lambda: "Archive selected" in window.text("modal-title"), "second archive confirmation")
                window.click(identifier="modal-confirm")
                wait_for(lambda: not artifact.exists(), "archive deletion")
                backup = wait_for(lambda: next(project.glob("*backup*"), None), "published backup")
                assert backup.exists()
                print("PASS: native archive execution and backup publication", flush=True)

                window.click(identifier="restore-btn")
                window.element(name="Restore", role="button")
                window.click(name="Restore", role="button")
                wait_for(lambda: artifact.exists(), "restored artifact")
                assert contents(artifact) == expected
                wait_for(lambda: "Restored to" in window.all_text(), "restore completion message")
                window.element(name="Restore", role="button")
                print("PASS: native backup discovery and file-content restoration", flush=True)

                # Restoration into an existing directory must preserve both copies.
                window.click(name="Restore", role="button")
                wait_for(
                    lambda: "refusing to restore" in window.all_text().lower(),
                    "restore collision diagnostic",
                )
                assert contents(artifact) == expected and backup.exists()
                window.click(identifier="restore-close")
                print("PASS: native restore collision refusal", flush=True)

                scan_and_select()
                window.click(identifier="trash-btn")
                wait_for(lambda: "trash" in window.text("modal-title").lower(), "trash confirmation")
                assert "trash" in window.text("modal-body").lower()
                window.click(identifier="modal-confirm")
                wait_for(lambda: not artifact.exists(), "OS trash move")
                metadata = wait_for(
                    lambda: next((data / "Trash/info").glob("*.trashinfo"), None),
                    "freedesktop trash metadata",
                )
                original = next(
                    line.removeprefix("Path=")
                    for line in metadata.read_text().splitlines() if line.startswith("Path=")
                )
                assert Path(unquote(original)) == artifact
                trashed = data / "Trash/files" / metadata.name.removesuffix(".trashinfo")
                assert contents(trashed) == expected
                shutil.move(trashed, artifact)
                metadata.unlink()
                assert contents(artifact) == expected
                history = json.loads((data / "nodewipe/history.json").read_text())
                assert len(history) == 2, history
                print("PASS: native trash move, metadata, manual file recovery, and history", flush=True)
            finally:
                try:
                    os.killpg(process.pid, signal.SIGTERM)
                except ProcessLookupError:
                    pass
                try:
                    process.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    os.killpg(process.pid, signal.SIGKILL)
                    process.wait()
                diagnostics = (root / "gui.log").read_text()
                if diagnostics:
                    print("GUI diagnostics:", diagnostics, file=sys.stderr)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", type=Path, help="Verified packaged GUI executable")
    arguments = parser.parse_args()
    if not sys.platform.startswith("linux"):
        raise SystemExit("This accessibility check requires Linux.")
    verify(arguments.binary.resolve(strict=True))
