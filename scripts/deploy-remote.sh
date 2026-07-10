#!/usr/bin/env bash

set -Eeuo pipefail

log() {
  printf '[remote] %s\n' "$*"
}

fail() {
  printf '[remote] ERROR: %s\n' "$*" >&2
  exit 1
}

usage() {
  cat <<'USAGE'
Usage:
  deploy-remote.sh preflight <deploy-root> <node-major> <pnpm-version>
  deploy-remote.sh deploy <deploy-root> <release-id> <archive-name> <checksum-name> <expected-sha256> <app-name> <retain-count> <health-url|auto> <health-attempts> <health-interval-seconds>
USAGE
}

require_command() {
  command -v "$1" >/dev/null 2>&1 || fail "required command not found: $1"
}

validate_deploy_root() {
  local deploy_root=$1
  [[ "$deploy_root" == /* ]] || fail "deploy root must be an absolute path: $deploy_root"
  [[ "$deploy_root" != "/" ]] || fail "deploy root must not be /"
  [[ "$deploy_root" != *$'\n'* && "$deploy_root" != *$'\r'* ]] || fail "deploy root contains a newline"
}

validate_release_id() {
  local release_id=$1
  [[ "$release_id" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$ ]] || fail "invalid release id: $release_id"
}

validate_file_name() {
  local value=$1
  local label=$2
  [[ "$value" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,255}$ ]] || fail "invalid $label: $value"
}

validate_sha256() {
  local value=$1
  [[ "$value" =~ ^[A-Fa-f0-9]{64}$ ]] || fail "invalid SHA256: $value"
}

validate_positive_integer() {
  local value=$1
  local label=$2
  [[ "$value" =~ ^[0-9]+$ ]] && (( value > 0 )) || fail "$label must be a positive integer: $value"
}

check_runtime() {
  local deploy_root=$1
  local expected_node_major=$2
  local expected_pnpm_version=$3

  validate_deploy_root "$deploy_root"
  [[ -d "$deploy_root" ]] || fail "deploy root does not exist: $deploy_root"
  deploy_root=$(cd "$deploy_root" && pwd -P)
  [[ -w "$deploy_root" ]] || fail "deploy root is not writable: $deploy_root"
  [[ -f "$deploy_root/.env" ]] || fail "required environment file is missing: $deploy_root/.env"
  [[ -s "$deploy_root/.env" ]] || fail "environment file is empty: $deploy_root/.env"
  [[ -r "$deploy_root/.env" ]] || fail "environment file is not readable: $deploy_root/.env"

  local command
  for command in node pnpm pm2 rsync curl tar sha256sum readlink grep; do
    require_command "$command"
  done

  local env_mode
  env_mode=$(node - "$deploy_root/.env" <<'NODE'
const fs = require("node:fs");
process.stdout.write((fs.statSync(process.argv[2]).mode & 0o777).toString(8));
NODE
  )
  (( (8#$env_mode & 0077) == 0 )) || fail "environment file must not be accessible by group or others: $deploy_root/.env (mode $env_mode; expected 600 or stricter)"

  local node_version node_major pnpm_version pm2_version
  node_version=$(node --version)
  node_major=${node_version#v}
  node_major=${node_major%%.*}
  [[ "$node_major" =~ ^[0-9]+$ ]] || fail "unable to parse remote Node.js version: $node_version"
  [[ "$node_major" == "$expected_node_major" ]] || fail "Node.js major mismatch: expected $expected_node_major, got $node_version"

  pnpm_version=$(pnpm --version)
  [[ "$pnpm_version" == "$expected_pnpm_version" ]] || fail "pnpm version mismatch: expected $expected_pnpm_version, got $pnpm_version"

  pm2_version=$(pm2 --version)
  rsync --version >/dev/null
  curl --version >/dev/null
  tar --version >/dev/null
  sha256sum --version >/dev/null

  mkdir -p "$deploy_root/incoming" "$deploy_root/releases"
  [[ -w "$deploy_root/incoming" ]] || fail "incoming directory is not writable: $deploy_root/incoming"
  [[ -w "$deploy_root/releases" ]] || fail "releases directory is not writable: $deploy_root/releases"

  log "preflight passed: node=$node_version pnpm=$pnpm_version pm2=$pm2_version"
  log "environment file: $deploy_root/.env"
}

atomic_symlink() {
  local target=$1
  local link_path=$2
  local temporary_link="${link_path}.tmp.$$"

  rm -f "$temporary_link"
  ln -s "$target" "$temporary_link"
  if ! node - "$temporary_link" "$link_path" <<'NODE'
const fs = require("node:fs");
fs.renameSync(process.argv[2], process.argv[3]);
NODE
  then
    rm -f "$temporary_link"
    return 1
  fi
}

resolve_health_url() {
  local requested_url=$1
  local env_file=$2

  if [[ "$requested_url" != "auto" ]]; then
    printf '%s\n' "$requested_url"
    return
  fi

  node - "$env_file" <<'NODE'
const fs = require("node:fs");
const envFile = process.argv[2];
const text = fs.readFileSync(envFile, "utf8");
let port = "3000";

for (const originalLine of text.split(/\r?\n/u)) {
  let line = originalLine.trim();
  if (!line || line.startsWith("#")) continue;
  if (line.startsWith("export ")) line = line.slice(7).trimStart();
  const separator = line.indexOf("=");
  if (separator < 0 || line.slice(0, separator).trim() !== "PORT") continue;

  let value = line.slice(separator + 1).trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1);
  } else {
    value = value.replace(/\s+#.*$/u, "").trim();
  }
  port = value;
}

if (!/^\d+$/u.test(port) || Number(port) < 1 || Number(port) > 65535) {
  console.error(`[remote] ERROR: invalid PORT in ${envFile}: ${port}`);
  process.exit(1);
}

process.stdout.write(`http://127.0.0.1:${port}/api/health\n`);
NODE
}

wait_for_health() {
  local health_url=$1
  local attempts=$2
  local interval_seconds=$3
  local attempt response last_response=""

  for ((attempt = 1; attempt <= attempts; attempt += 1)); do
    if response=$(curl --fail --silent --show-error --max-time 5 "$health_url" 2>&1); then
      if printf '%s' "$response" | grep -Eq '"ok"[[:space:]]*:[[:space:]]*true'; then
        log "health gate passed on attempt $attempt: $health_url"
        return 0
      fi
      last_response="unexpected response: $response"
    else
      last_response=$response
    fi

    if (( attempt < attempts )); then
      log "health gate attempt $attempt/$attempts failed; retrying in ${interval_seconds}s"
      sleep "$interval_seconds"
    fi
  done

  printf '[remote] health gate failed: %s\n' "$last_response" >&2
  return 1
}

prune_releases() {
  local releases_directory=$1
  local retain_count=$2
  local current_real=$3
  local previous_real=$4

  node - "$releases_directory" "$retain_count" "$current_real" "$previous_real" <<'NODE'
const fs = require("node:fs");
const path = require("node:path");

const releasesDirectory = path.resolve(process.argv[2]);
const retainCount = Number(process.argv[3]);
const protectedPaths = new Set(
  process.argv
    .slice(4)
    .filter(Boolean)
    .map((entry) => path.resolve(entry)),
);

const releases = fs
  .readdirSync(releasesDirectory, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
  .map((entry) => {
    const absolutePath = path.join(releasesDirectory, entry.name);
    return { absolutePath, mtimeMs: fs.statSync(absolutePath).mtimeMs };
  })
  .sort((left, right) => left.mtimeMs - right.mtimeMs);

let remaining = releases.length;
for (const release of releases) {
  if (remaining <= retainCount) break;
  if (protectedPaths.has(path.resolve(release.absolutePath))) continue;
  fs.rmSync(release.absolutePath, { recursive: true, force: true });
  remaining -= 1;
  process.stdout.write(`[remote] pruned release: ${release.absolutePath}\n`);
}

if (remaining > retainCount) {
  console.error(
    `[remote] ERROR: unable to reduce release history to ${retainCount}; ${remaining} protected or undeletable releases remain`,
  );
  process.exit(1);
}
NODE
}

run_deploy() {
  local deploy_root=$1
  local release_id=$2
  local archive_name=$3
  local checksum_name=$4
  local expected_sha256=$5
  local app_name=$6
  local retain_count=$7
  local requested_health_url=$8
  local health_attempts=$9
  local health_interval=${10}

  validate_deploy_root "$deploy_root"
  validate_release_id "$release_id"
  validate_file_name "$archive_name" "archive name"
  validate_file_name "$checksum_name" "checksum name"
  validate_sha256 "$expected_sha256"
  validate_file_name "$app_name" "PM2 app name"
  validate_positive_integer "$retain_count" "retain count"
  validate_positive_integer "$health_attempts" "health attempts"
  validate_positive_integer "$health_interval" "health interval"
  (( retain_count >= 2 )) || fail "retain count must be at least 2 so current and previous releases can be protected"
  [[ "$checksum_name" == "${archive_name}.sha256" ]] || fail "checksum name must be ${archive_name}.sha256"
  [[ "$requested_health_url" == "auto" || "$requested_health_url" =~ ^https?://[^[:space:]]+$ ]] || fail "invalid health URL: $requested_health_url"

  [[ -d "$deploy_root" ]] || fail "deploy root does not exist: $deploy_root"
  deploy_root=$(cd "$deploy_root" && pwd -P)
  [[ -f "$deploy_root/.env" && -s "$deploy_root/.env" && -r "$deploy_root/.env" ]] || fail "required readable, non-empty environment file is missing: $deploy_root/.env"

  local command
  for command in node pnpm pm2 curl tar sha256sum readlink grep; do
    require_command "$command"
  done


  local env_mode
  env_mode=$(node - "$deploy_root/.env" <<'NODE'
const fs = require("node:fs");
process.stdout.write((fs.statSync(process.argv[2]).mode & 0o777).toString(8));
NODE
  )
  (( (8#$env_mode & 0077) == 0 )) || fail "environment file must not be accessible by group or others: $deploy_root/.env (mode $env_mode; expected 600 or stricter)"

  local incoming_directory="$deploy_root/incoming"
  local releases_directory="$deploy_root/releases"
  local archive_path="$incoming_directory/$archive_name"
  local checksum_path="$incoming_directory/$checksum_name"
  local final_directory="$releases_directory/$release_id"
  local staging_directory="$releases_directory/.${release_id}.staging.$$"
  local current_link="$deploy_root/current"
  local previous_link="$deploy_root/previous"
  local health_url
  local final_created=0
  local preserve_final=0
  local deployment_succeeded=0

  cleanup() {
    rm -rf "$staging_directory"
    rm -f "$archive_path" "$checksum_path"
    if (( final_created == 1 && deployment_succeeded == 0 && preserve_final == 0 )); then
      rm -rf "$final_directory"
    fi
  }
  trap cleanup EXIT

  [[ -d "$incoming_directory" && -d "$releases_directory" ]] || fail "remote deployment directories are missing; run preflight first"
  [[ -f "$archive_path" ]] || fail "uploaded archive is missing: $archive_path"
  [[ -f "$checksum_path" ]] || fail "uploaded checksum is missing: $checksum_path"
  [[ ! -e "$final_directory" ]] || fail "immutable release directory already exists: $final_directory"
  [[ ! -e "$staging_directory" ]] || fail "staging directory already exists: $staging_directory"
  [[ ! -e "$current_link" || -L "$current_link" ]] || fail "current exists but is not a symlink: $current_link"
  [[ ! -e "$previous_link" || -L "$previous_link" ]] || fail "previous exists but is not a symlink: $previous_link"

  log "verifying SHA256 for $archive_name"
  local checksum_line actual_sha256
  checksum_line=$(<"$checksum_path")
  checksum_line=${checksum_line%$'\n'}
  [[ "$checksum_line" == "$expected_sha256  $archive_name" ]] || fail "checksum file does not match the SHA256 supplied by the publisher"
  (
    cd "$incoming_directory"
    sha256sum --check "$checksum_name"
  )
  actual_sha256=$(sha256sum "$archive_path")
  actual_sha256=${actual_sha256%% *}
  [[ "$actual_sha256" == "$expected_sha256" ]] || fail "archive SHA256 mismatch: expected $expected_sha256, got $actual_sha256"

  node - "$release_id" "$archive_path" <<'NODE'
const { execFileSync } = require("node:child_process");
const expectedRoot = process.argv[2];
const archivePath = process.argv[3];
const entries = execFileSync("tar", ["--list", "--gzip", `--file=${archivePath}`], {
  encoding: "utf8",
  maxBuffer: 32 * 1024 * 1024,
}).split(/\r?\n/u).filter(Boolean);
if (entries.length === 0) {
  console.error("[remote] ERROR: release archive is empty");
  process.exit(1);
}
for (const entry of entries) {
  if (/^[\\/]/u.test(entry) || entry.includes("\\") || /[\u0000-\u001f\u007f]/u.test(entry)) {
    console.error(`[remote] ERROR: unsafe archive path: ${JSON.stringify(entry)}`);
    process.exit(1);
  }
  const parts = entry.replace(/\/$/u, "").split("/");
  if (parts[0] !== expectedRoot || parts.some((part) => part === "" || part === "." || part === "..")) {
    console.error(`[remote] ERROR: archive entry is outside ${expectedRoot}: ${JSON.stringify(entry)}`);
    process.exit(1);
  }
}
NODE

  mkdir "$staging_directory"
  tar --extract --gzip --file="$archive_path" --directory="$staging_directory" --strip-components=1 --no-same-owner --no-same-permissions

  [[ -s "$staging_directory/apps/api/dist/main.js" ]] || fail "release is missing apps/api/dist/main.js"
  [[ -s "$staging_directory/apps/api/public/index.html" ]] || fail "release is missing apps/api/public/index.html"
  [[ -s "$staging_directory/BUILD_METADATA.json" ]] || fail "release is missing BUILD_METADATA.json"
  [[ -s "$staging_directory/THIRD_PARTY_NOTICES.txt" ]] || fail "release is missing THIRD_PARTY_NOTICES.txt"
  [[ ! -e "$staging_directory/.env" && ! -L "$staging_directory/.env" ]] || fail "release archive must not contain .env"

  node - "$staging_directory/BUILD_METADATA.json" "$release_id" "$staging_directory/package.json" "$staging_directory" <<'NODE'
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const metadataPath = process.argv[2];
const expectedReleaseId = process.argv[3];
const packageJsonPath = process.argv[4];
const releaseRoot = path.resolve(process.argv[5]);
const metadata = JSON.parse(fs.readFileSync(metadataPath, "utf8"));
if (metadata?.release?.id !== expectedReleaseId) {
  console.error(
    `[remote] ERROR: release metadata id mismatch: expected ${expectedReleaseId}, got ${metadata?.release?.id ?? "<missing>"}`,
  );
  process.exit(1);
}
for (const requiredAssertion of [
  "apps/api/dist/main.js",
  "apps/api/public/index.html",
  "THIRD_PARTY_NOTICES.txt",
]) {
  if (!metadata?.assertions?.includes(requiredAssertion)) {
    console.error(`[remote] ERROR: release metadata is missing required assertion: ${requiredAssertion}`);
    process.exit(1);
  }
}
const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, "utf8"));
if (typeof packageJson?.scripts?.["db:indexes"] !== "string" || !packageJson.scripts["db:indexes"].trim()) {
  console.error("[remote] ERROR: release package.json must define a non-empty db:indexes script");
  process.exit(1);
}

if (!Array.isArray(metadata?.payload)) {
  console.error("[remote] ERROR: release metadata payload manifest is missing");
  process.exit(1);
}

const expectedEntries = new Map();
for (const entry of metadata.payload) {
  if (!entry || typeof entry.path !== "string" || !["directory", "file"].includes(entry.type)) {
    console.error("[remote] ERROR: release metadata contains an invalid payload entry");
    process.exit(1);
  }
  const manifestPath = entry.type === "directory" ? entry.path.replace(/\/$/u, "") : entry.path;
  if (
    !manifestPath ||
    path.isAbsolute(manifestPath) ||
    manifestPath.includes("\\") ||
    manifestPath.split("/").some((segment) => !segment || segment === "." || segment === "..") ||
    expectedEntries.has(manifestPath)
  ) {
    console.error(`[remote] ERROR: unsafe or duplicate manifest path: ${JSON.stringify(entry.path)}`);
    process.exit(1);
  }
  expectedEntries.set(manifestPath, entry);
}

const actualEntries = new Map();
function walk(directory) {
  const names = fs.readdirSync(directory).sort((left, right) => left.localeCompare(right));
  for (const name of names) {
    const absolutePath = path.join(directory, name);
    const relativePath = path.relative(releaseRoot, absolutePath).split(path.sep).join("/");
    if (relativePath === "BUILD_METADATA.json") continue;
    const stats = fs.lstatSync(absolutePath);
    if (stats.isSymbolicLink()) {
      console.error(`[remote] ERROR: symbolic links are not allowed in the archived payload: ${relativePath}`);
      process.exit(1);
    }
    if (stats.isDirectory()) {
      actualEntries.set(relativePath, { type: "directory", stats, absolutePath });
      walk(absolutePath);
      continue;
    }
    if (stats.isFile()) {
      actualEntries.set(relativePath, { type: "file", stats, absolutePath });
      continue;
    }
    console.error(`[remote] ERROR: unsupported archived payload entry: ${relativePath}`);
    process.exit(1);
  }
}
walk(releaseRoot);

for (const [manifestPath, expected] of expectedEntries) {
  const actual = actualEntries.get(manifestPath);
  if (!actual || actual.type !== expected.type) {
    console.error(`[remote] ERROR: payload manifest type mismatch or missing entry: ${manifestPath}`);
    process.exit(1);
  }
  if (expected.type === "file") {
    if (actual.stats.size !== expected.size) {
      console.error(`[remote] ERROR: payload size mismatch: ${manifestPath}`);
      process.exit(1);
    }
    const sha256 = crypto.createHash("sha256").update(fs.readFileSync(actual.absolutePath)).digest("hex");
    if (sha256 !== expected.sha256) {
      console.error(`[remote] ERROR: payload SHA256 mismatch: ${manifestPath}`);
      process.exit(1);
    }
  }
}
for (const actualPath of actualEntries.keys()) {
  if (!expectedEntries.has(actualPath)) {
    console.error(`[remote] ERROR: archived payload contains an unmanifested entry: ${actualPath}`);
    process.exit(1);
  }
}
NODE

  log "installing production dependencies in staging release"
  (
    cd "$staging_directory"
    CI=1 pnpm install --prod --frozen-lockfile
  )

  # Do not expose production secrets to dependency install lifecycle scripts.
  ln -s "$deploy_root/.env" "$staging_directory/.env"
  log "creating explicit MongoDB indexes before activation"
  if ! (
    cd "$staging_directory"
    pnpm db:indexes
  ); then
    fail "pnpm db:indexes failed; current symlink was not changed and the old release remains active"
  fi

  mv "$staging_directory" "$final_directory"
  final_created=1

  local old_current_real=""
  local old_release_id=""
  local old_current_target=""
  local old_previous_real=""
  local old_previous_target=""
  if [[ -L "$current_link" ]]; then
    old_current_real=$(readlink -f "$current_link")
    [[ -d "$old_current_real" ]] || fail "current symlink target is not a directory: $old_current_real"
    [[ "$(dirname "$old_current_real")" == "$releases_directory" ]] || fail "current symlink points outside releases: $old_current_real"
    old_release_id=$(basename "$old_current_real")
    old_current_target="releases/$old_release_id"
  elif [[ -L "$previous_link" ]]; then
    fail "deployment state is inconsistent: previous exists while current is absent"
  fi

  if [[ -L "$previous_link" ]]; then
    old_previous_real=$(readlink -f "$previous_link")
    [[ -d "$old_previous_real" ]] || fail "previous symlink target is not a directory: $old_previous_real"
    [[ "$(dirname "$old_previous_real")" == "$releases_directory" ]] || fail "previous symlink points outside releases: $old_previous_real"
    old_previous_target="releases/$(basename "$old_previous_real")"
  fi

  local was_running=0
  if pm2 describe "$app_name" >/dev/null 2>&1; then
    was_running=1
  fi

  if [[ -z "$old_current_target" && "$was_running" == "1" ]]; then
    fail "PM2 app $app_name already exists but no managed current symlink is present; refusing to take over an unrelated process"
  fi

  health_url=$(resolve_health_url "$requested_health_url" "$deploy_root/.env")

  if [[ -n "$old_current_target" ]]; then
    atomic_symlink "$old_current_target" "$previous_link"
  fi
  if ! atomic_symlink "releases/$release_id" "$current_link"; then
    if [[ -n "$old_previous_target" ]]; then
      if ! atomic_symlink "$old_previous_target" "$previous_link"; then
        fail "failed to switch current to $release_id and failed to restore the previous symlink; current still points to the old release but previous requires manual repair"
      fi
    else
      rm -f "$previous_link"
    fi
    fail "failed to switch current symlink to release $release_id"
  fi
  log "activating release $release_id with pm2 startOrReload"

  rollback() {
    local reason=$1
    log "deployment failed after activation: $reason"

    if [[ -n "$old_current_target" ]]; then
      log "rolling current back through previous release $old_release_id"
      if ! atomic_symlink "$old_current_target" "$current_link"; then
        preserve_final=1
        fail "$reason; failed to restore current symlink to $old_release_id, manual intervention is required"
      fi
      if pm2 startOrReload "$current_link/ecosystem.config.cjs" --update-env && \
        wait_for_health "$health_url" "$health_attempts" "$health_interval"; then
        if [[ -n "$old_previous_target" ]]; then
          if ! atomic_symlink "$old_previous_target" "$previous_link"; then
            fail "$reason; rollback runtime succeeded but previous symlink restoration failed, manual repair is required"
          fi
        else
          rm -f "$previous_link"
        fi
        if ! pm2 save; then
          fail "$reason; rollback to $old_release_id is healthy but PM2 reboot state could not be saved"
        fi
        fail "$reason; rollback to $old_release_id succeeded"
      fi

      preserve_final=1
      fail "$reason; rollback to $old_release_id failed, manual intervention is required"
    fi

    log "no previous release exists; removing current and stopping $app_name"
    rm -f "$current_link"
    if pm2 describe "$app_name" >/dev/null 2>&1; then
      if ! pm2 delete "$app_name"; then
        preserve_final=1
        fail "$reason; first-deploy cleanup failed, manual intervention is required"
      fi
    fi
    if ! pm2 save; then
      fail "$reason; first-deploy runtime was removed but PM2 reboot state could not be saved"
    fi
    fail "$reason; no previous release was available"
  }

  if ! pm2 startOrReload "$current_link/ecosystem.config.cjs" --update-env; then
    rollback "pm2 startOrReload failed for $release_id"
  fi
  if ! wait_for_health "$health_url" "$health_attempts" "$health_interval"; then
    rollback "health gate failed for $release_id"
  fi

  log "saving the successful PM2 activation for reboot recovery"
  if ! pm2 save; then
    rollback "pm2 save failed after successful activation"
  fi

  deployment_succeeded=1

  local current_real previous_real=""
  current_real=$(readlink -f "$current_link")
  if [[ -L "$previous_link" ]]; then
    previous_real=$(readlink -f "$previous_link")
  fi
  if ! prune_releases "$releases_directory" "$retain_count" "$current_real" "$previous_real"; then
    log "WARNING: release history pruning failed; release $release_id remains active and must be cleaned up manually"
  fi

  log "deployment succeeded: $release_id"
  log "current -> $(readlink "$current_link")"
  if [[ -L "$previous_link" ]]; then
    log "previous -> $(readlink "$previous_link")"
  else
    log "previous -> <none>"
  fi
  cleanup
  trap - EXIT
}

main() {
  local action=${1:-}
  case "$action" in
    preflight)
      [[ $# -eq 4 ]] || { usage >&2; exit 2; }
      check_runtime "$2" "$3" "$4"
      ;;
    deploy)
      [[ $# -eq 11 ]] || { usage >&2; exit 2; }
      run_deploy "$2" "$3" "$4" "$5" "$6" "$7" "$8" "$9" "${10}" "${11}"
      ;;
    -h|--help)
      usage
      ;;
    *)
      usage >&2
      exit 2
      ;;
  esac
}

main "$@"
