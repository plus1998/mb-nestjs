#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { basename, resolve } from "node:path";

const APP_NAME = "mb-admin";
const root = resolve(import.meta.dirname, "..");
const remoteScriptPath = resolve(root, "scripts/deploy-remote.sh");
const sshOptions = [
  "-o",
  "BatchMode=yes",
  "-o",
  "ConnectTimeout=10",
  "-o",
  "StrictHostKeyChecking=accept-new",
];

function usage() {
  return `Usage: node scripts/publish.mjs [options] <user@host> [remote-path]\n\nArguments:\n  user@host              SSH target or SSH config alias\n  remote-path            Existing deploy root containing .env (default: /home/mb-admin)\n\nOptions:\n  --dry-run               Build and create/verify artifacts, but do not run SSH or rsync\n  --health-url <url>      Remote health URL (default: derive PORT from remote .env and use /api/health)\n  --retain <count>        Number of release directories to retain (default: 5, minimum: 2)\n  --health-attempts <n>   Health-check attempts (default: 30)\n  --health-interval <s>   Seconds between health checks (default: 2)\n  -h, --help              Show this help\n\nEnvironment:\n  MB_PUBLISH_ALLOW_DIRTY=1  Explicitly allow a dirty local Git tree (intended for controlled tests only)\n`;
}

function parsePositiveInteger(value, optionName, minimum = 1) {
  if (!/^[0-9]+$/.test(value)) {
    throw new Error(`[publish] ${optionName} must be an integer: ${value}`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum) {
    throw new Error(
      `[publish] ${optionName} must be at least ${minimum}: ${value}`,
    );
  }
  return parsed;
}

function parseArgs(argv) {
  const options = {
    dryRun: false,
    healthUrl: undefined,
    retain: 5,
    healthAttempts: 30,
    healthInterval: 2,
    help: false,
    positionals: [],
  };

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--") {
      continue;
    }
    if (argument === "--dry-run") {
      options.dryRun = true;
      continue;
    }
    if (argument === "-h" || argument === "--help") {
      options.help = true;
      continue;
    }
    if (
      [
        "--health-url",
        "--retain",
        "--health-attempts",
        "--health-interval",
      ].includes(argument)
    ) {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) {
        throw new Error(`[publish] ${argument} requires a value`);
      }
      index += 1;
      if (argument === "--health-url") options.healthUrl = value;
      if (argument === "--retain")
        options.retain = parsePositiveInteger(value, argument, 2);
      if (argument === "--health-attempts") {
        options.healthAttempts = parsePositiveInteger(value, argument);
      }
      if (argument === "--health-interval") {
        options.healthInterval = parsePositiveInteger(value, argument);
      }
      continue;
    }
    if (argument.startsWith("--")) {
      throw new Error(`[publish] unknown option: ${argument}\n\n${usage()}`);
    }
    options.positionals.push(argument);
  }

  if (options.help) return options;
  if (options.positionals.length < 1 || options.positionals.length > 2) {
    throw new Error(
      `[publish] expected <user@host> and optional [remote-path]\n\n${usage()}`,
    );
  }

  options.target = options.positionals[0];
  options.remotePath = options.positionals[1] || "/home/mb-admin";
  validateTarget(options.target);
  validateRemotePath(options.remotePath);
  if (options.healthUrl && !/^https?:\/\/\S+$/.test(options.healthUrl)) {
    throw new Error(
      `[publish] --health-url must be an http(s) URL without whitespace: ${options.healthUrl}`,
    );
  }
  return options;
}

function validateTarget(target) {
  const targetPattern =
    /^(?:[A-Za-z0-9._-]+@)?(?:[A-Za-z0-9._-]+|\[[A-Fa-f0-9:]+\])$/;
  if (!targetPattern.test(target)) {
    throw new Error(
      `[publish] invalid SSH target: ${target}. Use a user@host value or an SSH config alias without whitespace.`,
    );
  }
}

function validateRemotePath(remotePath) {
  if (!/^\/[A-Za-z0-9._/-]+$/.test(remotePath) || remotePath === "/") {
    throw new Error(
      `[publish] remote path must be an absolute non-root path using letters, digits, dot, underscore, hyphen, and slash: ${remotePath}`,
    );
  }
  if (
    remotePath.split("/").some((segment) => segment === "." || segment === "..")
  ) {
    throw new Error(
      `[publish] remote path must not contain . or .. segments: ${remotePath}`,
    );
  }
}

function shellQuote(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`;
}

function commandLine(command, args) {
  return [command, ...args]
    .map((part) => (String(part).includes(" ") ? shellQuote(part) : part))
    .join(" ");
}

function assertLocalCommand(command) {
  const result = spawnSync(command, ["--version"], {
    cwd: root,
    stdio: "ignore",
  });
  if (result.error?.code === "ENOENT") {
    throw new Error(`[publish] required local command not found: ${command}`);
  }
  if (result.error) {
    throw new Error(
      `[publish] failed to execute local command ${command}: ${result.error.message}`,
    );
  }
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: "inherit",
    ...options,
  });
  if (result.error) {
    throw new Error(
      `[publish] failed to execute ${command}: ${result.error.message}`,
    );
  }
  if (result.status !== 0) {
    throw new Error(
      `[publish] command exited with status ${result.status}: ${commandLine(command, args)}`,
    );
  }
  return result;
}

function capture(command, args) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (result.error) {
    throw new Error(
      `[publish] failed to execute ${command}: ${result.error.message}`,
    );
  }
  if (result.status !== 0) {
    const detail = result.stderr.trim() || result.stdout.trim();
    throw new Error(
      `[publish] command exited with status ${result.status}: ${commandLine(command, args)}${detail ? `\n${detail}` : ""}`,
    );
  }
  return result.stdout.trim();
}

async function sha256File(path) {
  const hash = createHash("sha256");
  hash.update(await readFile(path));
  return hash.digest("hex");
}

async function assertRegularFile(path, label) {
  let entry;
  try {
    entry = await lstat(path);
  } catch (error) {
    if (error?.code === "ENOENT") {
      throw new Error(`[publish] ${label} is missing: ${path}`);
    }
    throw error;
  }
  if (!entry.isFile() || entry.size === 0) {
    throw new Error(
      `[publish] ${label} must be a non-empty regular file: ${path}`,
    );
  }
}

function assertGitState(allowDirty) {
  const insideWorkTree = capture("git", ["rev-parse", "--is-inside-work-tree"]);
  if (insideWorkTree !== "true") {
    throw new Error("[publish] repository root is not inside a Git work tree");
  }

  const commit = capture("git", ["rev-parse", "HEAD"]);
  const status = capture("git", [
    "status",
    "--porcelain=v1",
    "--untracked-files=all",
  ]);
  if (status && !allowDirty) {
    throw new Error(
      `[publish] local Git tree is dirty; commit or stash all changes before publishing:\n${status}\n` +
        "[publish] controlled tests may explicitly set MB_PUBLISH_ALLOW_DIRTY=1",
    );
  }
  if (status && allowDirty) {
    console.warn(
      "[publish] WARNING: MB_PUBLISH_ALLOW_DIRTY=1 is set; publishing a dirty tree is explicitly allowed",
    );
    console.warn(status);
  }
  return { commit, status };
}

async function readRuntimeRequirements() {
  const packageJson = JSON.parse(
    await readFile(resolve(root, "package.json"), "utf8"),
  );
  const packageManagerMatch = /^pnpm@([^+\s]+)(?:\+.*)?$/.exec(
    packageJson.packageManager || "",
  );
  if (!packageManagerMatch) {
    throw new Error(
      "[publish] package.json packageManager must pin pnpm as pnpm@<version>",
    );
  }

  let nodeVersionSource = process.versions.node;
  try {
    nodeVersionSource = (
      await readFile(resolve(root, ".node-version"), "utf8")
    ).trim();
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  const nodeMajorMatch = /^(?:v)?([0-9]+)/.exec(nodeVersionSource);
  if (!nodeMajorMatch) {
    throw new Error(
      `[publish] unable to determine required Node.js major from: ${nodeVersionSource}`,
    );
  }

  return {
    nodeMajor: nodeMajorMatch[1],
    pnpmVersion: packageManagerMatch[1],
  };
}

async function createReleaseArtifact(expectedCommit) {
  const result = spawnSync(
    process.execPath,
    ["scripts/create-release.mjs", "--json"],
    {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  if (result.error) {
    throw new Error(
      `[publish] failed to run create-release.mjs: ${result.error.message}`,
    );
  }
  if (result.status !== 0) {
    throw new Error(
      `[publish] create-release.mjs failed:\n${result.stderr.trim() || result.stdout.trim()}`,
    );
  }

  let artifact;
  try {
    artifact = JSON.parse(result.stdout);
  } catch {
    throw new Error(
      `[publish] create-release.mjs returned invalid JSON:\n${result.stdout}`,
    );
  }

  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(artifact.releaseId || "")) {
    throw new Error(
      `[publish] create-release.mjs returned an invalid release id: ${artifact.releaseId}`,
    );
  }
  await assertRegularFile(artifact.archivePath, "release archive");
  await assertRegularFile(artifact.checksumPath, "release checksum");
  await assertRegularFile(artifact.metadataPath, "release build metadata");

  let metadata;
  try {
    metadata = JSON.parse(await readFile(artifact.metadataPath, "utf8"));
  } catch (error) {
    throw new Error(
      `[publish] invalid release build metadata: ${error instanceof Error ? error.message : error}`,
    );
  }
  if (metadata?.release?.id !== artifact.releaseId) {
    throw new Error(
      `[publish] release metadata id mismatch: expected ${artifact.releaseId}, got ${metadata?.release?.id ?? "<missing>"}`,
    );
  }
  if (metadata?.source?.commit !== expectedCommit) {
    throw new Error(
      `[publish] release metadata commit mismatch: expected ${expectedCommit}, got ${metadata?.source?.commit ?? "<missing>"}`,
    );
  }
  for (const requiredAssertion of [
    "apps/api/dist/main.js",
    "apps/api/public/index.html",
    "THIRD_PARTY_NOTICES.txt",
  ]) {
    if (!metadata?.assertions?.includes(requiredAssertion)) {
      throw new Error(
        `[publish] release metadata is missing required assertion: ${requiredAssertion}`,
      );
    }
  }

  const actualSha256 = await sha256File(artifact.archivePath);
  if (actualSha256 !== artifact.archiveSha256) {
    throw new Error(
      `[publish] release archive SHA256 mismatch: expected ${artifact.archiveSha256}, got ${actualSha256}`,
    );
  }
  const expectedChecksumLine = `${actualSha256}  ${basename(artifact.archivePath)}`;
  const checksumLine = (await readFile(artifact.checksumPath, "utf8")).trim();
  if (checksumLine !== expectedChecksumLine) {
    throw new Error(
      `[publish] checksum file content mismatch: expected "${expectedChecksumLine}", got "${checksumLine}"`,
    );
  }
  return artifact;
}

function runRemoteScript(target, action, args, script) {
  const remoteCommand = ["bash", "-s", "--", action, ...args]
    .map(shellQuote)
    .join(" ");
  run("ssh", [...sshOptions, target, remoteCommand], {
    input: script,
    stdio: ["pipe", "inherit", "inherit"],
  });
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(usage());
    return;
  }

  const allowDirty = process.env.MB_PUBLISH_ALLOW_DIRTY === "1";
  if (process.env.MB_PUBLISH_ALLOW_DIRTY && !allowDirty) {
    throw new Error(
      "[publish] MB_PUBLISH_ALLOW_DIRTY only accepts the explicit value 1",
    );
  }

  for (const command of ["git", "pnpm", "tar"]) {
    assertLocalCommand(command);
  }
  if (!options.dryRun) {
    for (const command of ["ssh", "rsync"]) {
      assertLocalCommand(command);
    }
    await assertRegularFile(remoteScriptPath, "remote deployment helper");
  }

  const initialGitState = assertGitState(allowDirty);
  const runtime = await readRuntimeRequirements();

  console.log(
    `[publish] building and packaging commit ${initialGitState.commit}`,
  );
  const artifact = await createReleaseArtifact(initialGitState.commit);

  const postReleaseCommit = capture("git", ["rev-parse", "HEAD"]);
  if (postReleaseCommit !== initialGitState.commit) {
    throw new Error(
      `[publish] HEAD changed during build/release: started at ${initialGitState.commit}, ended at ${postReleaseCommit}`,
    );
  }
  if (!allowDirty) assertGitState(false);
  console.log(`[publish] release id: ${artifact.releaseId}`);
  console.log(`[publish] archive SHA256: ${artifact.archiveSha256}`);

  if (options.dryRun) {
    console.log(
      "[publish] dry-run complete; SSH, remote preflight, rsync, activation, health gate, and rollback were not executed",
    );
    console.log(`[publish] artifact: ${artifact.archivePath}`);
    console.log(`[publish] checksum: ${artifact.checksumPath}`);
    return;
  }

  const remoteScript = await readFile(remoteScriptPath, "utf8");
  console.log(
    `[publish] running remote preflight on ${options.target}:${options.remotePath}`,
  );
  runRemoteScript(
    options.target,
    "preflight",
    [options.remotePath, runtime.nodeMajor, runtime.pnpmVersion],
    remoteScript,
  );

  const remoteDestination = `${options.target}:${options.remotePath}/incoming/`;
  console.log(
    `[publish] uploading immutable artifacts to ${remoteDestination}`,
  );
  run(
    "rsync",
    [
      "-az",
      "--partial",
      "-e",
      `ssh ${sshOptions.join(" ")}`,
      artifact.archivePath,
      artifact.checksumPath,
      remoteDestination,
    ],
    { stdio: "inherit" },
  );

  console.log(`[publish] activating release ${artifact.releaseId}`);
  runRemoteScript(
    options.target,
    "deploy",
    [
      options.remotePath,
      artifact.releaseId,
      basename(artifact.archivePath),
      basename(artifact.checksumPath),
      artifact.archiveSha256,
      APP_NAME,
      String(options.retain),
      options.healthUrl || "auto",
      String(options.healthAttempts),
      String(options.healthInterval),
    ],
    remoteScript,
  );

  console.log(
    `[publish] deployed ${artifact.releaseId} to ${options.target}:${options.remotePath}`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  if (
    process.env.MB_PUBLISH_DEBUG === "1" &&
    error instanceof Error &&
    error.stack
  ) {
    console.error(error.stack);
  }
  process.exitCode = 1;
});
