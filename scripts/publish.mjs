import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

const target = process.argv[2];
const remotePath = process.argv[3] || "/home/mb-admin";
const appName = "mb-admin";

if (!target) {
  console.error("Usage: pnpm run publish <user@host> [remotePath]");
  process.exit(1);
}

const root = resolve(import.meta.dirname, "..");
const releaseRoot = `${resolve(root, ".release/mb-admin")}/`;
const sshOptions = ["-o", "StrictHostKeyChecking=accept-new"];

function shellQuote(value) {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

execFileSync("pnpm", ["build"], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/create-release.mjs"], { cwd: root, stdio: "inherit" });
execFileSync("ssh", [...sshOptions, target, `mkdir -p ${shellQuote(remotePath)}`], { stdio: "inherit" });
execFileSync("rsync", [
  "-az",
  "--delete",
  "--exclude",
  ".env",
  "--exclude",
  "node_modules",
  "--exclude",
  "**/node_modules",
  "--exclude",
  "*.log",
  "-e",
  `ssh ${sshOptions.join(" ")}`,
  releaseRoot,
  `${target}:${remotePath}/`,
], {
  stdio: "inherit",
});

const remoteCommand = [
  `cd ${shellQuote(remotePath)}`,
  "pnpm install --prod --frozen-lockfile",
  `if pm2 describe ${shellQuote(appName)} >/dev/null 2>&1; then pm2 reload ecosystem.config.cjs --update-env; else pm2 start ecosystem.config.cjs --update-env; fi`,
].join(" && ");

execFileSync("ssh", [...sshOptions, target, remoteCommand], { stdio: "inherit" });

console.log(`[publish] deployed release to ${target}:${remotePath}`);
