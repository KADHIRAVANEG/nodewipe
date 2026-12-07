const https = require("https");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const PKG = require("../package.json");
const REPO = "KADHIRAVANEG/nodewipe";

function assetNameForPlatform(platform = process.platform, arch = process.arch) {
  const names = {
    "linux/x64": "nodewipe-linux-x86_64",
    "linux/arm64": "nodewipe-linux-aarch64",
    "darwin/x64": "nodewipe-macos-x86_64",
    "darwin/arm64": "nodewipe-macos-aarch64",
    "win32/x64": "nodewipe-windows-x86_64.exe",
  };
  const asset = names[`${platform}/${arch}`];
  if (!asset) throw new Error(`Unsupported platform: ${platform}/${arch}. Build from source instead.`);
  return asset;
}

function fetchBuffer(url, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, { headers: { "User-Agent": "nodewipe-installer" } }, (res) => {
      if ([301, 302, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if (redirectsLeft <= 0) return reject(new Error("Too many redirects"));
        return resolve(fetchBuffer(new URL(res.headers.location, url), redirectsLeft - 1));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`Download failed: HTTP ${res.statusCode} for ${url}`));
      }
      const chunks = [];
      let length = 0;
      res.on("data", (chunk) => {
        length += chunk.length;
        if (length > 128 * 1024 * 1024) {
          res.destroy(new Error("Download exceeds 128 MiB limit"));
          return;
        }
        chunks.push(chunk);
      });
      res.on("error", reject);
      res.on("aborted", () => reject(new Error("Download interrupted")));
      res.on("end", () => resolve(Buffer.concat(chunks)));
    });
    request.setTimeout(30000, () => request.destroy(new Error("Download timed out")));
    request.on("error", reject);
  });
}

function verifyChecksum(binary, manifest, asset) {
  const entries = manifest.toString("utf8").split(/\r?\n/).map((line) => line.trim().split(/\s+/))
    .filter((fields) => fields.length === 2 && fields[1].replace(/^\*/, "") === asset);
  if (entries.length !== 1 || !/^[a-fA-F0-9]{64}$/.test(entries[0][0])) {
    throw new Error(`Expected one valid checksum entry for ${asset}`);
  }
  const actual = crypto.createHash("sha256").update(binary).digest("hex");
  if (entries[0][0].toLowerCase() !== actual) throw new Error(`Checksum mismatch for ${asset}`);
}

async function main({ download = fetchBuffer, binDir = path.join(__dirname, "..", "bin") } = {}) {
  const asset = assetNameForPlatform();
  const base = `https://github.com/${REPO}/releases/download/v${PKG.version}`;
  const binary = await download(`${base}/${asset}`);
  const manifest = await download(`${base}/SHA256SUMS`);
  verifyChecksum(binary, manifest, asset);
  fs.mkdirSync(binDir, { recursive: true });
  const dest = path.join(binDir, process.platform === "win32" ? "nodewipe.exe" : "nodewipe");
  const staged = `${dest}.${crypto.randomBytes(12).toString("hex")}.tmp`;
  try {
    fs.writeFileSync(staged, binary, { flag: "wx", mode: 0o755 });
    fs.renameSync(staged, dest);
  } finally {
    fs.rmSync(staged, { force: true });
  }
  console.log(`nodewipe: installed verified ${asset} (v${PKG.version}).`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`nodewipe install failed: ${err.message}`);
    console.error("Build from source with 'cargo install nodewipe' instead.");
    process.exitCode = 1;
  });
}
module.exports = { assetNameForPlatform, fetchBuffer, verifyChecksum, main };
