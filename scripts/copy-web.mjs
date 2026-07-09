import { cp, rm } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const source = resolve(root, "apps/web/dist");
const target = resolve(root, "apps/api/public");

await rm(target, { recursive: true, force: true });
await cp(source, target, { recursive: true });

console.log(`[copy-web] ${source} -> ${target}`);
