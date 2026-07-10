import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";

const require = createRequire(import.meta.url);
const packageRoot = resolve(import.meta.dirname, "..");
const buildScript = resolve(import.meta.dirname, "build.mjs");
const tsc = resolve(dirname(require.resolve("typescript")), "../bin/tsc");
const children = new Set();
let shuttingDown = false;

const initialBuild = spawnSync(process.execPath, [buildScript], {
  cwd: packageRoot,
  stdio: "inherit",
});
if (initialBuild.status !== 0) {
  process.exit(initialBuild.status ?? 1);
}

const compiler = spawn(
  process.execPath,
  [tsc, "-p", "tsconfig.build.json", "--watch", "--preserveWatchOutput"],
  { cwd: packageRoot, stdio: "inherit" },
);
const server = spawn(
  process.execPath,
  ["--watch", "--watch-preserve-output", "dist/main.js"],
  { cwd: packageRoot, stdio: "inherit" },
);
children.add(compiler);
children.add(server);

function shutdown(signal, exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) child.kill(signal);
  }
  setTimeout(() => process.exit(exitCode), 250).unref();
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => shutdown(signal));
}

for (const child of children) {
  child.on("exit", (code, signal) => {
    children.delete(child);
    if (!shuttingDown) {
      const exitCode = code ?? (signal ? 1 : 0);
      shutdown("SIGTERM", exitCode);
    }
  });
}
