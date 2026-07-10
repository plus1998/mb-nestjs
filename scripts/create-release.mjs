#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  access,
  cp,
  lstat,
  link,
  mkdir,
  readFile,
  readdir,
  readlink,
  rename,
  rm,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";

const APP_NAME = "mb-admin";
const root = resolve(import.meta.dirname, "..");

const REQUIRED_ENTRIES = [
  "package.json",
  "pnpm-workspace.yaml",
  "pnpm-lock.yaml",
  ".env.example",
  "ecosystem.config.cjs",
  "README.md",
  "apps/api/package.json",
  "apps/api/dist",
  "apps/api/public",
  "THIRD_PARTY_NOTICES.txt",
];

const OPTIONAL_ENTRIES = [
  ".node-version",
  ".nvmrc",
  "LICENSE",
  "LICENSE.md",
  "LICENSE.txt",
  "CHANGELOG",
  "CHANGELOG.md",
  "CHANGELOG.txt",
  "THIRD_PARTY_NOTICES",
  "THIRD_PARTY_NOTICES.md",
];

function usage() {
  return `Usage: node scripts/create-release.mjs [options]\n\nRuns pnpm notices:check and a full pnpm build before packaging.\n\nOptions:\n  --output-dir <path>  Artifact directory (default: .release/${APP_NAME})\n  --release-id <id>    Explicit immutable release id\n  --json               Print a machine-readable JSON result\n  -h, --help           Show this help\n`;
}

function parseArgs(argv) {
  const options = {
    outputDir: resolve(root, ".release", APP_NAME),
    releaseId: undefined,
    json: false,
    help: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--json") {
      options.json = true;
      continue;
    }
    if (argument === "-h" || argument === "--help") {
      options.help = true;
      continue;
    }
    if (argument === "--output-dir" || argument === "--release-id") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) {
        throw new Error(`[release] ${argument} requires a value`);
      }
      index += 1;
      if (argument === "--output-dir") {
        options.outputDir = isAbsolute(value) ? value : resolve(root, value);
      } else {
        options.releaseId = value;
      }
      continue;
    }
    throw new Error(`[release] unknown argument: ${argument}\n\n${usage()}`);
  }

  return options;
}

function run(command, args, options = {}) {
  try {
    return execFileSync(command, args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 10 * 1024 * 1024,
      ...options,
    }).trim();
  } catch (error) {
    const stderr = error?.stderr?.toString().trim();
    const stdout = error?.stdout?.toString().trim();
    const detail =
      [stderr, stdout].filter(Boolean).join("\n") ||
      error?.message ||
      String(error);
    throw new Error(
      `[release] command failed: ${command} ${args.join(" ")}\n${detail}`,
    );
  }
}

function tryRun(command, args) {
  try {
    return run(command, args);
  } catch {
    return undefined;
  }
}

async function pathExists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function assertFile(relativePath, description) {
  const absolutePath = resolve(root, relativePath);
  let entry;
  try {
    entry = await lstat(absolutePath);
  } catch (error) {
    if (error?.code === "ENOENT") {
      throw new Error(`[release] missing ${description}: ${relativePath}`);
    }
    throw error;
  }
  if (!entry.isFile()) {
    throw new Error(
      `[release] ${description} must be a regular file: ${relativePath}`,
    );
  }
  if (entry.size === 0) {
    throw new Error(`[release] ${description} is empty: ${relativePath}`);
  }
}

async function assertEntry(relativePath) {
  try {
    await lstat(resolve(root, relativePath));
  } catch (error) {
    if (error?.code === "ENOENT") {
      throw new Error(
        `[release] required release entry is missing: ${relativePath}`,
      );
    }
    throw error;
  }
}

async function sha256File(path) {
  const hash = createHash("sha256");
  hash.update(await readFile(path));
  return hash.digest("hex");
}

function toPosixPath(path) {
  return path.split(sep).join("/");
}

async function collectPayloadEntries(
  baseDirectory,
  currentDirectory = baseDirectory,
) {
  const names = await readdir(currentDirectory);
  names.sort((left, right) => left.localeCompare(right));
  const entries = [];

  for (const name of names) {
    const absolutePath = join(currentDirectory, name);
    const relativePath = toPosixPath(relative(baseDirectory, absolutePath));
    if (
      !relativePath ||
      relativePath.startsWith("/") ||
      relativePath.includes("\\") ||
      relativePath.split("/").some((segment) => segment === "..") ||
      /[\u0000-\u001f\u007f]/u.test(relativePath)
    ) {
      throw new Error(
        `[release] unsafe filesystem path in release payload: ${JSON.stringify(relativePath)}`,
      );
    }
    const entry = await lstat(absolutePath);
    const mode = entry.mode & 0o777;

    if (entry.isDirectory()) {
      entries.push({ path: `${relativePath}/`, type: "directory", mode });
      entries.push(
        ...(await collectPayloadEntries(baseDirectory, absolutePath)),
      );
      continue;
    }
    if (entry.isFile()) {
      entries.push({
        path: relativePath,
        type: "file",
        mode,
        size: entry.size,
        sha256: await sha256File(absolutePath),
      });
      continue;
    }
    if (entry.isSymbolicLink()) {
      throw new Error(
        `[release] symbolic links are not allowed in the release payload: ${relativePath} -> ${await readlink(absolutePath)}`,
      );
    }
    throw new Error(
      `[release] unsupported filesystem entry in release payload: ${relativePath}`,
    );
  }

  return entries;
}

function validateReleaseId(releaseId) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(releaseId)) {
    throw new Error(
      "[release] release id must be 1-128 characters and contain only letters, digits, dot, underscore, or hyphen",
    );
  }
}

function compactTimestamp(date) {
  return date
    .toISOString()
    .replaceAll("-", "")
    .replaceAll(":", "")
    .replace(".000", "");
}

async function createRelease(options) {
  run("pnpm", ["notices:check"]);
  run("pnpm", ["build"]);

  await assertFile("apps/api/dist/main.js", "compiled API entrypoint");
  await assertFile("apps/api/public/index.html", "built web entrypoint");
  await assertFile("THIRD_PARTY_NOTICES.txt", "generated third-party notices");

  for (const entry of REQUIRED_ENTRIES) {
    await assertEntry(entry);
  }

  const packageJson = JSON.parse(
    await readFile(resolve(root, "package.json"), "utf8"),
  );
  const createdAt = new Date();
  const gitCommit = run("git", ["rev-parse", "HEAD"]);
  const gitShortCommit = run("git", ["rev-parse", "--short=12", "HEAD"]);
  const gitStatus = run("git", [
    "status",
    "--porcelain=v1",
    "--untracked-files=all",
  ]);
  const gitDirty = gitStatus.length > 0;
  const releaseId =
    options.releaseId ||
    `${packageJson.version}-${compactTimestamp(createdAt)}-g${gitShortCommit}${gitDirty ? "-dirty" : ""}`;
  validateReleaseId(releaseId);

  const outputDirectory = resolve(options.outputDir);
  const releaseDirectory = resolve(outputDirectory, releaseId);
  const archivePath = resolve(outputDirectory, `${releaseId}.tar.gz`);
  const checksumPath = `${archivePath}.sha256`;
  const stagingDirectory = resolve(
    outputDirectory,
    `.${releaseId}.staging-${process.pid}-${randomBytes(4).toString("hex")}`,
  );
  const temporaryArchivePath = resolve(
    outputDirectory,
    `.${releaseId}.tar.gz.tmp-${process.pid}-${randomBytes(4).toString("hex")}`,
  );

  await mkdir(outputDirectory, { recursive: true });
  for (const candidate of [releaseDirectory, archivePath, checksumPath]) {
    if (await pathExists(candidate)) {
      throw new Error(
        `[release] refusing to overwrite immutable release output: ${candidate}`,
      );
    }
  }

  let finalizedDirectory = false;
  let finalizedArchive = false;
  let finalizedChecksum = false;

  try {
    await mkdir(stagingDirectory);

    const entries = [...REQUIRED_ENTRIES];
    for (const optionalEntry of OPTIONAL_ENTRIES) {
      if (await pathExists(resolve(root, optionalEntry))) {
        entries.push(optionalEntry);
      }
    }

    for (const entry of entries) {
      await cp(resolve(root, entry), resolve(stagingDirectory, entry), {
        recursive: true,
        preserveTimestamps: true,
      });
    }

    await keepRuntimeScripts(resolve(stagingDirectory, "package.json"), [
      "start",
      "db:indexes",
    ]);
    await keepRuntimeScripts(
      resolve(stagingDirectory, "apps/api/package.json"),
      ["start:prod", "db:indexes"],
    );

    await assertCopiedFile(
      stagingDirectory,
      "apps/api/dist/main.js",
      "compiled API entrypoint",
    );
    await assertCopiedFile(
      stagingDirectory,
      "apps/api/public/index.html",
      "built web entrypoint",
    );
    await assertCopiedFile(
      stagingDirectory,
      "THIRD_PARTY_NOTICES.txt",
      "generated third-party notices",
    );

    const payloadEntries = await collectPayloadEntries(stagingDirectory);
    const metadata = {
      schemaVersion: 1,
      application: {
        name: packageJson.name || APP_NAME,
        version: packageJson.version,
      },
      release: {
        id: releaseId,
        createdAt: createdAt.toISOString(),
      },
      source: {
        commit: gitCommit,
        shortCommit: gitShortCommit,
        branch: tryRun("git", ["branch", "--show-current"]) || null,
        exactTag:
          tryRun("git", ["describe", "--tags", "--exact-match", "HEAD"]) ||
          null,
        commitDate: run("git", ["show", "-s", "--format=%cI", "HEAD"]),
        dirty: gitDirty,
        status: gitDirty ? gitStatus.split("\n") : [],
      },
      toolchain: {
        node: process.version,
        pnpm: run("pnpm", ["--version"]),
      },
      build: {
        commands: ["pnpm notices:check", "pnpm build"],
      },
      inputs: {
        pnpmLockSha256: await sha256File(resolve(root, "pnpm-lock.yaml")),
        thirdPartyNoticesSha256: await sha256File(
          resolve(root, "THIRD_PARTY_NOTICES.txt"),
        ),
      },
      assertions: [
        "apps/api/dist/main.js",
        "apps/api/public/index.html",
        "THIRD_PARTY_NOTICES.txt",
      ],
      payload: payloadEntries,
    };

    await writeFile(
      resolve(stagingDirectory, "BUILD_METADATA.json"),
      `${JSON.stringify(metadata, null, 2)}\n`,
      { flag: "wx", mode: 0o644 },
    );

    await rename(stagingDirectory, releaseDirectory);
    finalizedDirectory = true;

    run("tar", [
      "-czf",
      temporaryArchivePath,
      "-C",
      outputDirectory,
      releaseId,
    ], {
      env: { ...process.env, COPYFILE_DISABLE: "1" },
    });
    await link(temporaryArchivePath, archivePath);
    finalizedArchive = true;
    await unlink(temporaryArchivePath);

    const archiveSha256 = await sha256File(archivePath);
    await writeFile(
      checksumPath,
      `${archiveSha256}  ${basename(archivePath)}\n`,
      {
        flag: "wx",
        mode: 0o644,
      },
    );
    finalizedChecksum = true;

    return {
      releaseId,
      releaseDirectory,
      metadataPath: resolve(releaseDirectory, "BUILD_METADATA.json"),
      archivePath,
      checksumPath,
      archiveSha256,
    };
  } catch (error) {
    await rm(stagingDirectory, { recursive: true, force: true });
    await rm(temporaryArchivePath, { force: true });
    if (finalizedChecksum) await rm(checksumPath, { force: true });
    if (finalizedArchive) await rm(archivePath, { force: true });
    if (finalizedDirectory)
      await rm(releaseDirectory, { recursive: true, force: true });
    throw error;
  }
}

async function assertCopiedFile(releaseDirectory, relativePath, description) {
  const path = resolve(releaseDirectory, relativePath);
  const entry = await stat(path);
  if (!entry.isFile() || entry.size === 0) {
    throw new Error(
      `[release] copied ${description} is missing or empty: ${relativePath}`,
    );
  }
}

async function keepRuntimeScripts(packagePath, scriptNames) {
  const packageJson = JSON.parse(await readFile(packagePath, "utf8"));
  const runtimeScripts = {};
  for (const scriptName of scriptNames) {
    const command = packageJson.scripts?.[scriptName];
    if (typeof command !== "string" || command.length === 0) {
      throw new Error(
        `[release] package is missing required runtime script ${scriptName}: ${packagePath}`,
      );
    }
    runtimeScripts[scriptName] = command;
  }
  packageJson.scripts = runtimeScripts;
  await writeFile(packagePath, `${JSON.stringify(packageJson, null, 2)}\n`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(usage());
    return;
  }

  const result = await createRelease(options);
  if (options.json) {
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return;
  }

  console.log(`[release] id: ${result.releaseId}`);
  console.log(`[release] directory: ${result.releaseDirectory}`);
  console.log(`[release] archive: ${result.archivePath}`);
  console.log(`[release] sha256: ${result.archiveSha256}`);
  console.log(`[release] checksum file: ${result.checksumPath}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  if (
    process.env.MB_RELEASE_DEBUG === "1" &&
    error instanceof Error &&
    error.stack
  ) {
    console.error(error.stack);
  }
  process.exitCode = 1;
});
