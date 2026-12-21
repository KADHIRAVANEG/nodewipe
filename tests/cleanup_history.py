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

    preview = run("reclaim", "1GB", root, "--json")
    assert preview.returncode == 0, preview.stderr
    preview_report = json.loads(preview.stdout)
    assert preview_report["phase"] == "preview" and preview_report["dry_run"]
    assert len(preview_report["candidates"]) == 2
    dry_run = run("reclaim", "1GB", root, "--json", "--yes", "--dry-run")
    assert dry_run.returncode == 0, dry_run.stderr
    assert len(json.loads(dry_run.stdout)["candidates"]) == 2
    assert (root / "ok/node_modules").exists()
    assert not (root / "data/nodewipe/history.json").exists()

    blocked_project = root / "blocked"
    blocked_project.chmod(0o555)
    history = root / "data/nodewipe/history.json"
    try:
        result = run("reclaim", "1GB", root, "--mode", "permanent", "--yes", "--json")
        assert result.returncode != 0, (result.stdout, result.stderr)
        report = json.loads(result.stdout)
        assert report["phase"] == "execution" and report["dry_run"] is False
        assert len(report["results"]) == 1 and len(report["errors"]) == 1, report
        assert report["freed_bytes"] == report["results"][0]["freed_bytes"]
        assert report["errors"][0]["error"]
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

    successful_artifact = root / "ok/node_modules"
    successful_artifact.mkdir()
    (successful_artifact / "payload").write_bytes(os.urandom(4096))
    successful_item = dict(plan["items"][0], path=str(successful_artifact))
    plan["items"].append(successful_item)
    plan_file.write_text(json.dumps(plan))

    blocked_project.chmod(0o555)
    try:
        failure = run("plan", "apply", plan_file, "--mode", "permanent", "--yes", "--json")
        assert failure.returncode != 0, (failure.stdout, failure.stderr)
        report = json.loads(failure.stdout)
        assert len(report["failed"]) == 1 and not report["skipped"], report
        assert report["applied_count"] == 1 and report["freed_bytes"] > 0, report
        assert not successful_artifact.exists()
        assert len(json.loads(history.read_text())) == 2
    finally:
        blocked_project.chmod(0o755)

    pinned = run("pin", "add", blocked_project)
    assert pinned.returncode == 0, pinned.stderr
    protected = run("plan", "apply", plan_file, "--mode", "permanent", "--yes", "--json")
    assert protected.returncode == 0, (protected.stdout, protected.stderr)
    report = json.loads(protected.stdout)
    assert len(report["skipped"]) == 2 and not report["failed"], report
    unpinned = run("pin", "remove", blocked_project)
    assert unpinned.returncode == 0, unpinned.stderr

    result = run("plan", "apply", plan_file, "--mode", "permanent", "--yes")
    assert result.returncode == 0, (result.stdout, result.stderr)
    entries = json.loads(history.read_text())
    assert len(entries) == 3 and entries[2]["kind"] == "node_modules", entries

    empty = run("reclaim", "1GB", root, "--json", "--yes", "--mode", "permanent")
    assert empty.returncode == 0, empty.stderr
    report = json.loads(empty.stdout)
    assert not report["results"] and not report["errors"], report

print("PASS: reclaim JSON preview/execution, partial failures, plan failures and protected skips")
