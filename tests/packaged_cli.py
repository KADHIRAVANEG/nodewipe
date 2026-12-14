"""Exercise the release binary against a disposable project."""
import json
import os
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

    project = root / "project"
    artifact = project / "node_modules"
    artifact.mkdir(parents=True)
    (project / "package.json").write_text("{}")
    content = b"recover this file\n" * 8192
    payload = artifact / "fixture"
    payload.write_bytes(content)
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
    run("restore", archive)
    assert payload.read_bytes() == content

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
