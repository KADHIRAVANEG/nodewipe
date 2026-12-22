"""Exercise the release binary against a disposable project."""
import json
import os
import shutil
from urllib.parse import unquote
from pathlib import Path
import subprocess
import sys
import tempfile

binary = Path(sys.argv[1]).resolve()
with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp).resolve()
    env = dict(os.environ, HOME=tmp, XDG_DATA_HOME=tmp, XDG_CONFIG_HOME=tmp,
               APPDATA=tmp, LOCALAPPDATA=tmp, USERPROFILE=tmp)

    def run(*args):
        return json.loads(subprocess.check_output([binary, *args, "--json"], env=env))

    project = root / "project with spaces"
    artifact = project / "node_modules"
    artifact.mkdir(parents=True)
    (project / "package.json").write_text("{}")
    content = b"recover this file\n" * 8192
    payload = artifact / "fixture"
    payload.write_bytes(content)
    nested = artifact / "nested" / "日本語"
    nested.mkdir(parents=True)
    (nested / "binary.dat").write_bytes(bytes(range(256)) * 64)
    (artifact / "empty").write_bytes(b"")

    def contents(directory):
        return {
            str(file.relative_to(directory)): file.read_bytes()
            for file in directory.rglob("*") if file.is_file()
        }

    expected_contents = contents(artifact)
    assert any(Path(e["path"]).samefile(artifact) for e in run("scan", project)["entries"])
    preview, = run("delete", artifact, "--mode", "archive", "--dry-run")
    assert preview["eligible"] and payload.read_bytes() == content
    deleted, = run("delete", artifact, "--mode", "archive", "--yes")
    archive = Path(deleted["archive_path"])
    assert archive.exists() and not artifact.exists()
    stat = archive.stat()
    retained = stat.st_blocks * 512 if hasattr(stat, "st_blocks") else stat.st_size
    expected = 0 if archive.is_dir() else max(0, deleted["size_bytes"] - retained)
    assert deleted["freed_bytes"] == expected
    # A restore must preserve an existing destination and its recoverable backup.
    artifact.mkdir()
    conflict = artifact / "existing"
    conflict.write_bytes(b"keep existing data")
    collision = subprocess.run(
        [binary, "restore", archive, "--json"], env=env, capture_output=True, text=True
    )
    assert collision.returncode != 0
    assert conflict.read_bytes() == b"keep existing data" and archive.exists()
    shutil.rmtree(artifact)
    run("restore", archive)
    assert contents(artifact) == expected_contents

    broken = project / "invalid-backup.tar.gz"
    broken.write_bytes(b"invalid gzip data")
    corrupted = subprocess.run(
        [binary, "restore", broken, "--json"], env=env, capture_output=True, text=True
    )
    assert corrupted.returncode != 0
    assert contents(artifact) == expected_contents
    assert broken.read_bytes() == b"invalid gzip data"

    # Linux trash can be redirected entirely into this temporary data directory.
    if sys.platform.startswith("linux"):
        history = root / "nodewipe" / "history.json"
        entries = json.loads(history.read_text())
        assert len(entries) == 1 and entries[0]["freed_bytes"] == expected
        del entries[0]["freed_bytes"]
        history.write_text(json.dumps(entries))
        trashed, = run("delete", artifact, "--mode", "trash", "--yes")
        assert trashed["size_bytes"] > 0 and trashed["freed_bytes"] == 0
        stats = run("stats")
        assert stats["entries_without_estimate"] == 1
        assert stats["total_deletions"] == 2 and stats["total_freed_bytes"] == 0

        # Recover from the isolated freedesktop trash using the recorded original path.
        metadata = list((root / "Trash/info").glob("*.trashinfo"))
        assert len(metadata) == 1, metadata
        original = next(
            line.removeprefix("Path=")
            for line in metadata[0].read_text().splitlines() if line.startswith("Path=")
        )
        assert Path(unquote(original)) == artifact
        trashed_path = root / "Trash/files" / metadata[0].name.removesuffix(".trashinfo")
        assert contents(trashed_path) == expected_contents
        shutil.move(trashed_path, artifact)
        metadata[0].unlink()
        assert contents(artifact) == expected_contents

print("PASS: scan, preview, archive, collision refusal, restore, corrupt archive refusal"
      + (", Linux trash metadata and file recovery" if sys.platform.startswith("linux") else ""))
