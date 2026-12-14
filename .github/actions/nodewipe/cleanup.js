const { spawnSync } = require("node:child_process");
const fs = require("node:fs");

function runCleanup(env = process.env, spawn = spawnSync) {
  function invoke(args) {
    const result = spawn("nodewipe", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(result.stderr || `nodewipe exited with ${result.status}`);
    return JSON.parse(result.stdout);
  }
  if (!["delete", "dry-run", "dedupe"].includes(env.MODE)) throw new Error("Unknown cleanup mode");
  const target = env.TARGET || ".";
  let reclaimed = 0;
  if (env.MODE === "dedupe") {
    if (env.OLDER_THAN || env.EXCLUDE) throw new Error("Age and artifact filters apply to delete and dry-run modes");
    reclaimed = invoke(["dedupe", "--json", "--", target]).reclaimed_bytes;
  } else {
    const args = ["scan", "--json", "--no-git"];
    if (env.OLDER_THAN) args.push("--older-than", env.OLDER_THAN);
    if (env.EXCLUDE) args.push("--exclude-types", env.EXCLUDE);
    args.push("--", target);
    const scan = invoke(args);
    if (!Array.isArray(scan.entries)) throw new Error("Invalid scan output");
    for (const entry of scan.entries) {
      if (typeof entry.path !== "string") throw new Error("Invalid artifact path");
      // Calling delete for each scanned artifact keeps project roots out of deletion arguments.
      if (env.MODE === "dry-run") {
        const result = spawn("nodewipe", ["delete", "--dry-run", "--", entry.path], { encoding: "utf8" });
        if (result.error) throw result.error;
        if (result.status !== 0) throw new Error([result.stdout, result.stderr].filter(Boolean).join("\n") || `nodewipe exited with ${result.status}`);
        process.stdout.write(result.stdout);
      } else {
        const deleted = invoke(["delete", "--json", "--yes", "--", entry.path]);
        if (!Array.isArray(deleted)) throw new Error("Invalid deletion output");
        reclaimed += deleted.reduce((sum, item) => sum + item.freed_bytes, 0);
      }
    }
  }
  if (!Number.isSafeInteger(reclaimed) || reclaimed < 0) throw new Error("Invalid reclaimed byte count");
  if (env.GITHUB_OUTPUT) fs.appendFileSync(env.GITHUB_OUTPUT, `reclaimed-bytes=${reclaimed}\n`);
  if (env.ENABLE_SUMMARY === "true" && env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(env.GITHUB_STEP_SUMMARY,
      `## nodewipe cleanup\n\nMode ${env.MODE}. Reclaimed ${reclaimed} bytes during this step.\n`);
  }
  return reclaimed;
}
if (require.main === module) {
  try { runCleanup(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { runCleanup };
