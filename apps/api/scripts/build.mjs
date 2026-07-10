import { execFileSync } from "node:child_process";
import { rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";

const require = createRequire(import.meta.url);
const packageRoot = resolve(import.meta.dirname, "..");
const tsc = resolve(dirname(require.resolve("typescript")), "../bin/tsc");

await Promise.all([
  rm(resolve(packageRoot, "dist"), { recursive: true, force: true }),
  rm(resolve(packageRoot, "tsconfig.build.tsbuildinfo"), { force: true }),
]);

execFileSync(process.execPath, [tsc, "-p", "tsconfig.build.json"], {
  cwd: packageRoot,
  stdio: "inherit",
});
