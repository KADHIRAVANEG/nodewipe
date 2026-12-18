const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { main, assetNameForPlatform } = require("../npm-package/scripts/download-binary.js");
const { runCleanup } = require("../.github/actions/nodewipe/cleanup.js");
const binary = Buffer.from("verified binary fixture");
const digest = crypto.createHash("sha256").update(binary).digest("hex");
const asset = assetNameForPlatform();
const manifests = {
  valid: `${digest}  ${asset}\n`,
  missing: `${digest}  unrelated\n`,
  substring: `${digest}  ${asset}.sig\n`,
  duplicate: `${digest}  ${asset}\n${digest}  ${asset}\n`,
  malformed: `bad  ${asset}\n`,
  mismatch: `${"0".repeat(64)}  ${asset}\n`,
};
for (const [kind, manifest] of Object.entries(manifests)) {
  test(`npm installer verifies ${kind} manifest before replacing installation`, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nodewipe-npm-test-"));
    const dest = path.join(dir, process.platform === "win32" ? "nodewipe.exe" : "nodewipe");
    fs.writeFileSync(dest, "old installation");
    const urls = [];
    const download = async (url) => { urls.push(url); return url.endsWith("SHA256SUMS") ? Buffer.from(manifest) : binary; };
    try {
      if (kind === "valid") {
        await main({ binDir: dir, download });
        assert.deepEqual(fs.readFileSync(dest), binary);
      } else {
        await assert.rejects(main({ binDir: dir, download }));
        assert.equal(fs.readFileSync(dest, "utf8"), "old installation");
      }
      assert.equal(new URL(urls[0]).pathname.split("/").slice(0, -1).join("/"), new URL(urls[1]).pathname.split("/").slice(0, -1).join("/"));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
}
test("npm installer preserves installation when checksum download fails", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nodewipe-npm-test-"));
  const dest = path.join(dir, process.platform === "win32" ? "nodewipe.exe" : "nodewipe");
  fs.writeFileSync(dest, "old");
  try {
    await assert.rejects(main({ binDir: dir, download: async (url) => {
      if (url.endsWith("SHA256SUMS")) throw new Error("HTTP 404");
      return binary;
    }}));
    assert.equal(fs.readFileSync(dest, "utf8"), "old");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

if (process.platform !== "win32") {
  for (const [kind, manifest] of Object.entries(manifests)) {
    test(`shell installer verifies ${kind} manifest before replacing installation`, () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nodewipe-shell-test-"));
      fs.writeFileSync(path.join(dir, "binary"), binary);
      fs.writeFileSync(path.join(dir, "manifest"), manifest);
      fs.writeFileSync(path.join(dir, "installed"), "old");
      const script = `source "$1"\ncurl() { local url="$2" dest="$4"; if [[ "$url" == */SHA256SUMS ]]; then cp "$TEST_FIXTURE/manifest" "$dest"; else cp "$TEST_FIXTURE/binary" "$dest"; fi; }\ninstall_binary "https://github.com/KADHIRAVANEG/nodewipe/releases/download/v1.0.0/$TEST_ASSET" "$TEST_FIXTURE/installed"\n`;
      try {
        const result = spawnSync("bash", ["-c", script, "test", path.resolve("install.sh")], {
          env: { ...process.env, TEST_FIXTURE: dir, TEST_ASSET: asset }, encoding: "utf8",
        });
        assert.equal(result.status === 0, kind === "valid", result.stderr);
        assert.deepEqual(fs.readFileSync(path.join(dir, "installed")), kind === "valid" ? binary : Buffer.from("old"));
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    });
  }
}

test("action deletes scanned artifacts with exact paths and reports only current bytes", () => {
  const calls = [];
  const artifact = "/tmp/project with spaces\nand newline/node_modules";
  const reclaimed = runCleanup({ TARGET: "/tmp/project", MODE: "delete", OLDER_THAN: "7d", EXCLUDE: "venv" }, (_, args) => {
    calls.push(args);
    return { status: 0, stdout: JSON.stringify(args[0] === "scan" ? { entries: [{ path: artifact }] } : [{ freed_bytes: 12 }]) };
  });
  assert.equal(reclaimed, 12);
  assert.deepEqual(calls[0], ["scan", "--json", "--no-git", "--older-than", "7d", "--exclude-types", "venv", "--", "/tmp/project"]);
  assert.deepEqual(calls[1], ["delete", "--json", "--yes", "--", artifact]);
});
test("action aborts after scan failure and rejects invalid modes", () => {
  assert.throws(() => runCleanup({ MODE: "delete" }, () => ({ status: 1, stderr: "scan failed" })), /scan failed/);
  assert.throws(() => runCleanup({ MODE: "unexpected" }), /Unknown cleanup mode/);
});

test("release manifest preparation verifies every asset before rewriting packaging", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nodewipe-release-test-"));
  const assets = path.join(dir, "assets");
  fs.mkdirSync(assets);
  fs.cpSync("packaging", path.join(dir, "packaging"), { recursive: true, filter: (src) => !src.split(path.sep).includes(".git") });
  const names = ["nodewipe-linux-x86_64", "nodewipe-linux-aarch64", "nodewipe-macos-x86_64", "nodewipe-macos-aarch64", "nodewipe-windows-x86_64.exe"];
  for (const name of names) fs.writeFileSync(path.join(assets, name), binary);
  fs.writeFileSync(path.join(assets, "SHA256SUMS"), names.map(name => `${digest}  ${name}\n`).join(""));
  const python = process.platform === "win32" ? "python" : "python3";
  const args = ["scripts/prepare_release.py", "--root", dir, "--assets", assets, "--tag", "v1.2.3"];
  try {
    const success = spawnSync(python, args, { encoding: "utf8" });
    assert.equal(success.status, 0, success.stderr);
    const scoop = JSON.parse(fs.readFileSync(path.join(dir, "packaging/scoop/nodewipe.json")));
    assert.equal(scoop.version, "1.2.3");
    assert.equal(scoop.architecture["64bit"].hash, digest);
    assert.match(scoop.architecture["64bit"].url, /v1\.2\.3/);
    const formula = fs.readFileSync(path.join(dir, "packaging/homebrew/Formula/nodewipe.rb"), "utf8");
    assert.equal((formula.match(new RegExp(digest, "g")) || []).length, 4);
    const before = fs.readFileSync(path.join(dir, "packaging/aur/PKGBUILD"));
    fs.writeFileSync(path.join(assets, names[0]), "tampered");
    const failure = spawnSync(python, args, { encoding: "utf8" });
    assert.notEqual(failure.status, 0);
    assert.deepEqual(fs.readFileSync(path.join(dir, "packaging/aur/PKGBUILD")), before);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

if (process.platform !== "win32") {
  test("shell CLI entry point installs the exact release asset and its man page", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nodewipe-shell-main-"));
    const binDir = path.join(dir, "bin");
    fs.mkdirSync(binDir);
    const fixtureBinary = Buffer.from("#!/usr/bin/env bash\nprintf '.TH nodewipe 1\\n'\n");
    const fixtureDigest = crypto.createHash("sha256").update(fixtureBinary).digest("hex");
    fs.writeFileSync(path.join(dir, "binary"), fixtureBinary);
    fs.writeFileSync(path.join(dir, "manifest"), `${fixtureDigest}  nodewipe-linux-x86_64\n`);
    fs.writeFileSync(path.join(dir, "metadata"), '{\n"assets": [\n{"browser_download_url": "https://github.com/KADHIRAVANEG/nodewipe/releases/download/v1.0.0/nodewipe-linux-x86_64.sig"},\n{"browser_download_url": "https://github.com/KADHIRAVANEG/nodewipe/releases/download/v1.0.0/nodewipe-linux-x86_64"}\n]\n}\n');
    const script = `source "$1"\nuname() { if [ "$1" = "-s" ]; then echo Linux; else echo x86_64; fi; }\ncurl() { if [[ "$2" == */releases/latest ]]; then cat "$TEST_FIXTURE/metadata"; elif [[ "$2" == */SHA256SUMS ]]; then cp "$TEST_FIXTURE/manifest" "$4"; else cp "$TEST_FIXTURE/binary" "$4"; fi; }\nmain --cli\n`;
    try {
      const result = spawnSync("bash", ["-c", script, "test", path.resolve("install.sh")], {
        env: { ...process.env, TEST_FIXTURE: dir, XDG_BIN_HOME: binDir, XDG_DATA_HOME: path.join(dir, "data"), PATH: `${binDir}:${process.env.PATH}` }, encoding: "utf8",
      });
      assert.equal(result.status, 0, result.stdout + result.stderr);
      assert.deepEqual(fs.readFileSync(path.join(binDir, "nodewipe")), fixtureBinary);
      assert.match(fs.readFileSync(path.join(dir, "data/man/man1/nodewipe.1"), "utf8"), /\.TH nodewipe 1/);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  test("shell installer preserves installation when manifest download fails", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nodewipe-shell-failure-"));
    fs.writeFileSync(path.join(dir, "binary"), binary);
    fs.writeFileSync(path.join(dir, "installed"), "old");
    const script = `source "$1"\ncurl() { if [[ "$2" == */SHA256SUMS ]]; then return 22; fi; cp "$TEST_FIXTURE/binary" "$4"; }\ninstall_binary "https://github.com/KADHIRAVANEG/nodewipe/releases/download/v1.0.0/$TEST_ASSET" "$TEST_FIXTURE/installed"\n`;
    try {
      const result = spawnSync("bash", ["-c", script, "test", path.resolve("install.sh")], {
        env: { ...process.env, TEST_FIXTURE: dir, TEST_ASSET: asset }, encoding: "utf8",
      });
      assert.notEqual(result.status, 0);
      assert.equal(fs.readFileSync(path.join(dir, "installed"), "utf8"), "old");
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
}

test("release preparation generates version, installer and locale files in the generated WinGet manifest", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "nodewipe-release-manifest-"));
  try {
    fs.cpSync(path.resolve("packaging"), path.join(root, "packaging"), { recursive: true });
    const assets = path.join(root, "assets");
    fs.mkdirSync(assets);
    const names = ["nodewipe-linux-x86_64", "nodewipe-linux-aarch64",
      "nodewipe-macos-x86_64", "nodewipe-macos-aarch64", "nodewipe-windows-x86_64.exe"];
    for (const name of names) fs.writeFileSync(path.join(assets, name), binary);
    fs.writeFileSync(path.join(assets, "SHA256SUMS"),
      names.map(name => `${digest}  ${name}\n`).join(""));
    const result = spawnSync(process.platform === "win32" ? "python" : "python3",
      [path.resolve("scripts/prepare_release.py"), "--root", root, "--assets", assets, "--tag", "v1.0.1"],
      { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const manifest = fs.readFileSync(path.join(root, "packaging/winget/KADHIRAVANEG.nodewipe.yaml"), "utf8");
    assert.match(manifest, /^PackageVersion: 1\.0\.1$/m);
    assert.match(manifest, /^ManifestType: version$/m);
    assert.match(manifest, /^DefaultLocale: en-US$/m);
    const installer = fs.readFileSync(path.join(root, "packaging/winget/KADHIRAVANEG.nodewipe.installer.yaml"), "utf8");
    const locale = fs.readFileSync(path.join(root, "packaging/winget/KADHIRAVANEG.nodewipe.locale.en-US.yaml"), "utf8");
    assert.match(installer, /^ManifestType: installer$/m);
    assert.match(locale, /^ManifestType: defaultLocale$/m);
    assert.match(locale, /^PackageLocale: en-US$/m);
    for (const text of [installer, locale]) assert.match(text, /^PackageVersion: 1\.0\.1$/m);
    assert.ok(installer.includes(`InstallerSha256: ${digest}`));
    assert.ok(installer.includes("/releases/download/v1.0.1/nodewipe-windows-x86_64.exe"));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("action reports the pinned path when a dry-run preview fails", () => {
  const artifact = "/project/node_modules";
  assert.throws(() => runCleanup({ MODE: "dry-run" }, (_, args) =>
    args[0] === "scan"
      ? { status: 0, stdout: JSON.stringify({ entries: [{ path: artifact }] }) }
      : { status: 1, stdout: "skipped /project/node_modules: pinned project", stderr: "" }
  ), /skipped \/project\/node_modules: pinned project/);
});
