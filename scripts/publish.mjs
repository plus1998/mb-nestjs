import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

const target = process.argv[2];
const remotePath = process.argv[3] || "/home/mb-admin";

if (!target) {
  console.error("Usage: pnpm publish <user@host> [remotePath]");
  process.exit(1);
}

const root = resolve(import.meta.dirname, "..");
const releaseRoot = resolve(root, ".release/mb-admin/");

execFileSync("pnpm", ["build"], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/create-release.mjs"], { cwd: root, stdio: "inherit" });
execFileSync("ssh", [target, `mkdir -p ${remotePath}`], { stdio: "inherit" });
execFileSync("rsync", ["-az", "--delete", releaseRoot, `${target}:${remotePath}/`], {
  stdio: "inherit",
});

console.log(`[publish] uploaded release to ${target}:${remotePath}`);
