import { cp, mkdir, rm } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const releaseRoot = resolve(root, ".release/mb-admin");

await rm(releaseRoot, { recursive: true, force: true });
await mkdir(resolve(releaseRoot, "apps/api"), { recursive: true });

const entries = [
  ["package.json", "package.json"],
  ["pnpm-workspace.yaml", "pnpm-workspace.yaml"],
  ["pnpm-lock.yaml", "pnpm-lock.yaml"],
  [".env.example", ".env.example"],
  ["ecosystem.config.cjs", "ecosystem.config.cjs"],
  ["README.md", "README.md"],
  ["apps/api/package.json", "apps/api/package.json"],
  ["apps/api/dist", "apps/api/dist"],
  ["apps/api/public", "apps/api/public"],
];

for (const [from, to] of entries) {
  await cp(resolve(root, from), resolve(releaseRoot, to), { recursive: true });
}

console.log(`[release] created ${releaseRoot}`);
