"""Linux CLI regression for partial cleanup failures and history consistency."""
import json
import os
from pathlib import Path
import subprocess
import tempfile

binary = Path("target/debug/nodewipe").resolve()

with tempfile.TemporaryDirectory() as temporary:
    root = Path(temporary)
    environment = dict(
        os.environ,
        XDG_DATA_HOME=str(root / "data"),
        XDG_CONFIG_HOME=str(root / "config"),
    )

    def run(*arguments):
        return subprocess.run(
            [str(binary), *map(str, arguments)],
            env=environment,
            capture_output=True,
            text=True,
        )

    for name in ["ok", "blocked"]:
        project = root / name
        artifact = project / "node_modules"
        artifact.mkdir(parents=True)
        (project / "package.json").write_text("{}")
        (artifact / "payload").write_bytes(os.urandom(4096))

    blocked_project = root / "blocked"
    blocked_project.chmod(0o555)
    history = root / "data/nodewipe/history.json"
    try:
        result = run("reclaim", "1GB", root, "--mode", "permanent", "--yes")
        assert result.returncode != 0, (result.stdout, result.stderr)
        assert not (root / "ok/node_modules").exists()
        assert (blocked_project / "node_modules").exists()
        entries = json.loads(history.read_text())
        assert len(entries) == 1 and entries[0]["freed_bytes"] > 0, entries
        assert entries[0]["kind"] == "node_modules", entries
    finally:
        blocked_project.chmod(0o755)

    plan = {
        "version": 1,
        "created_at_secs": 0,
        "root": str(root),
        "profile": None,
        "total_proposed_bytes": 4096,
        "formatted_total": "4 KB",
        "items": [{
            "path": str(blocked_project / "node_modules"),
            "kind": "Node modules",
            "size_bytes": 4096,
            "formatted_size": "4 KB",
            "risk_level": "Low",
            "recovery_command": None,
        }],
    }
    plan_file = root / "plan.json"
    plan_file.write_text(json.dumps(plan))
    preview = run("plan", "apply", plan_file, "--mode", "permanent", "--dry-run")
    assert preview.returncode == 0, (preview.stdout, preview.stderr)
    assert len(json.loads(history.read_text())) == 1

    result = run("plan", "apply", plan_file, "--mode", "permanent", "--yes")
    assert result.returncode == 0, (result.stdout, result.stderr)
    entries = json.loads(history.read_text())
    assert len(entries) == 2 and entries[1]["kind"] == "node_modules", entries

print("PASS: partial reclaim fails; reclaim and plan each record successful cleanup once")
