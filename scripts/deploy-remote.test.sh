#!/usr/bin/env bash

set -Eeuo pipefail

repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)
sandbox=""
release_directory=""
archive_path=""
checksum_path=""

cleanup() {
  [[ -z "$sandbox" ]] || rm -rf "$sandbox"
  [[ -z "$release_directory" ]] || rm -rf "$release_directory"
  [[ -z "$archive_path" ]] || rm -f "$archive_path"
  [[ -z "$checksum_path" ]] || rm -f "$checksum_path"
  rmdir "$repo/.release/mb-admin" "$repo/.release" 2>/dev/null || true
}
trap cleanup EXIT

publish_help=$(node "$repo/scripts/publish.mjs" -- --help)
grep -q -- '--dry-run' <<<"$publish_help"
echo '[deploy-test] publish CLI argument separator passed'

json_field() {
  node -e '
const value = JSON.parse(process.argv[1]);
const field = process.argv[2];
if (typeof value[field] !== "string" || value[field].length === 0) {
  console.error(`[deploy-test] release JSON is missing ${field}`);
  process.exit(1);
}
process.stdout.write(value[field]);
' "$1" "$2"
}

printf '%s\n' '[deploy-test] creating a fresh release artifact'
artifact_json=$(cd "$repo" && node scripts/create-release.mjs --json)
release_id=$(json_field "$artifact_json" releaseId)
release_directory=$(json_field "$artifact_json" releaseDirectory)
archive_path=$(json_field "$artifact_json" archivePath)
checksum_path=$(json_field "$artifact_json" checksumPath)
expected_sha256=$(json_field "$artifact_json" archiveSha256)
archive_name=$(basename "$archive_path")
checksum_name=$(basename "$checksum_path")

[[ -f "$archive_path" && -f "$checksum_path" && -d "$release_directory" ]] || {
  printf '%s\n' '[deploy-test] generated release files are incomplete' >&2
  exit 1
}
node - "$release_directory" <<'NODE'
const fs = require("node:fs");
const path = require("node:path");
const root = process.argv[2];
const rootPackage = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const apiPackage = JSON.parse(fs.readFileSync(path.join(root, "apps/api/package.json"), "utf8"));
const rootScripts = Object.keys(rootPackage.scripts || {}).sort();
const apiScripts = Object.keys(apiPackage.scripts || {}).sort();
if (JSON.stringify(rootScripts) !== JSON.stringify(["db:indexes", "start"])) {
  throw new Error(`release root exposes non-runtime scripts: ${rootScripts.join(", ")}`);
}
if (JSON.stringify(apiScripts) !== JSON.stringify(["db:indexes", "start:prod"])) {
  throw new Error(`release API exposes non-runtime scripts: ${apiScripts.join(", ")}`);
}
NODE
echo '[deploy-test] release package exposes runtime-only scripts'

sandbox=$(mktemp -d "${TMPDIR:-/tmp}/mb-deploy-chain.XXXXXX")
fakebin="$sandbox/bin"
mkdir -p "$fakebin"

cat > "$fakebin/pnpm" <<'FAKE_PNPM'
#!/usr/bin/env bash
set -Eeuo pipefail
printf '[fake-pnpm] cwd=%s args=%s\n' "$PWD" "$*" >> "$FAKE_PM2_STATE/commands.log"
case "${1:-}" in
  install)
    [[ ! -e .env && ! -L .env ]] || {
      echo 'production .env was exposed during pnpm install' >&2
      exit 91
    }
    mkdir -p node_modules
    printf 'install-without-env\n' >> "$FAKE_PM2_STATE/assertions.log"
    ;;
  db:indexes)
    [[ -L .env && -s .env ]] || {
      echo 'production .env missing during db:indexes' >&2
      exit 92
    }
    printf 'indexes-with-env\n' >> "$FAKE_PM2_STATE/assertions.log"
    [[ "${FAKE_INDEX_FAIL:-0}" != 1 ]] || exit 93
    ;;
  --version)
    echo 11.10.0
    ;;
  *)
    echo "unexpected fake pnpm command: $*" >&2
    exit 94
    ;;
esac
FAKE_PNPM

cat > "$fakebin/pm2" <<'FAKE_PM2'
#!/usr/bin/env bash
set -Eeuo pipefail
state=$FAKE_PM2_STATE
mkdir -p "$state"
printf '[fake-pm2] %s\n' "$*" >> "$state/commands.log"
case "${1:-}" in
  --version)
    echo 6.0.0
    ;;
  describe)
    [[ -f "$state/app" ]]
    ;;
  startOrReload)
    [[ -f "$2" ]] || {
      echo "missing ecosystem file: $2" >&2
      exit 81
    }
    [[ "${FAKE_PM2_START_FAIL:-0}" != 1 ]] || exit 82
    touch "$state/app"
    readlink "$FAKE_DEPLOY_ROOT/current" >> "$state/activated.log"
    ;;
  save)
    count=0
    [[ ! -f "$state/save-count" ]] || count=$(<"$state/save-count")
    count=$((count + 1))
    printf '%s\n' "$count" > "$state/save-count"
    if [[ -n "${FAKE_PM2_SAVE_FAIL_AT:-}" && "$count" == "$FAKE_PM2_SAVE_FAIL_AT" ]]; then
      exit 83
    fi
    ;;
  delete)
    rm -f "$state/app"
    ;;
  *)
    echo "unexpected fake pm2 command: $*" >&2
    exit 84
    ;;
esac
FAKE_PM2

cat > "$fakebin/curl" <<'FAKE_CURL'
#!/usr/bin/env bash
set -Eeuo pipefail
if [[ "${1:-}" == --version ]]; then
  echo 'curl 8'
  exit 0
fi
target=''
[[ ! -L "$FAKE_DEPLOY_ROOT/current" ]] || target=$(readlink "$FAKE_DEPLOY_ROOT/current")
printf '[fake-curl] current=%s args=%s\n' "$target" "$*" >> "$FAKE_PM2_STATE/commands.log"
if [[ -n "${FAKE_HEALTH_FAIL_TARGET:-}" && "$target" == *"$FAKE_HEALTH_FAIL_TARGET"* ]]; then
  echo 'simulated unhealthy release' >&2
  exit 22
fi
printf '{"ok":true}\n'
FAKE_CURL

chmod +x "$fakebin"/*

new_root() {
  local name=$1
  local root="$sandbox/$name"
  mkdir -p "$root/incoming" "$root/releases" "$root/state"
  printf 'PORT=39001\n' > "$root/.env"
  chmod 600 "$root/.env"
  cp "$archive_path" "$root/incoming/$archive_name"
  cp "$checksum_path" "$root/incoming/$checksum_name"
  printf '%s\n' "$root"
}

add_old_release() {
  local root=$1
  local name=$2
  mkdir -p "$root/releases/$name"
  printf 'module.exports={apps:[]};\n' > "$root/releases/$name/ecosystem.config.cjs"
}

run_deploy() {
  local root=$1
  shift
  PATH="$fakebin:$PATH" \
    FAKE_PM2_STATE="$root/state" \
    FAKE_DEPLOY_ROOT="$root" \
    "$repo/scripts/deploy-remote.sh" deploy \
    "$root" "$release_id" "$archive_name" "$checksum_name" \
    "$expected_sha256" mb-admin 5 auto 1 1 "$@"
}

# First deployment: install must not see .env; index task must see it; PM2 state must be saved.
root=$(new_root first)
run_deploy "$root"
[[ $(readlink "$root/current") == "releases/$release_id" ]]
[[ ! -e "$root/previous" && ! -L "$root/previous" ]]
[[ $(<"$root/state/save-count") == 1 ]]
grep -qx 'install-without-env' "$root/state/assertions.log"
grep -qx 'indexes-with-env' "$root/state/assertions.log"
echo '[deploy-test] first deployment passed'

# Update deployment: preserve old current as previous and save the new reboot state.
root=$(new_root update)
add_old_release "$root" old-release
ln -s releases/old-release "$root/current"
touch "$root/state/app"
run_deploy "$root"
[[ $(readlink "$root/current") == "releases/$release_id" ]]
[[ $(readlink "$root/previous") == 'releases/old-release' ]]
[[ $(<"$root/state/save-count") == 1 ]]
echo '[deploy-test] update deployment passed'

# Health failure: rollback runtime/current/previous, save rollback boot state, remove failed release.
root=$(new_root rollback)
add_old_release "$root" old-release
add_old_release "$root" older-release
ln -s releases/old-release "$root/current"
ln -s releases/older-release "$root/previous"
touch "$root/state/app"
set +e
output=$(PATH="$fakebin:$PATH" \
  FAKE_PM2_STATE="$root/state" \
  FAKE_DEPLOY_ROOT="$root" \
  FAKE_HEALTH_FAIL_TARGET="$release_id" \
  "$repo/scripts/deploy-remote.sh" deploy \
  "$root" "$release_id" "$archive_name" "$checksum_name" \
  "$expected_sha256" mb-admin 5 auto 1 1 2>&1)
status=$?
set -e
[[ $status -ne 0 ]]
grep -q 'rollback to old-release succeeded' <<<"$output"
[[ $(readlink "$root/current") == 'releases/old-release' ]]
[[ $(readlink "$root/previous") == 'releases/older-release' ]]
[[ ! -e "$root/releases/$release_id" ]]
[[ $(<"$root/state/save-count") == 1 ]]
echo '[deploy-test] health rollback passed'

# Index failure: no activation and no final release.
root=$(new_root index-fail)
add_old_release "$root" old-release
ln -s releases/old-release "$root/current"
touch "$root/state/app"
set +e
output=$(PATH="$fakebin:$PATH" \
  FAKE_PM2_STATE="$root/state" \
  FAKE_DEPLOY_ROOT="$root" \
  FAKE_INDEX_FAIL=1 \
  "$repo/scripts/deploy-remote.sh" deploy \
  "$root" "$release_id" "$archive_name" "$checksum_name" \
  "$expected_sha256" mb-admin 5 auto 1 1 2>&1)
status=$?
set -e
[[ $status -ne 0 ]]
grep -q 'db:indexes failed' <<<"$output"
[[ $(readlink "$root/current") == 'releases/old-release' ]]
[[ ! -e "$root/releases/$release_id" ]]
echo '[deploy-test] index failure isolation passed'

# Publisher-supplied hash is a trust anchor; replacing archive and checksum together is rejected.
root=$(new_root integrity)
printf 'tamper' >> "$root/incoming/$archive_name"
tampered=$(node -e '
const crypto = require("node:crypto");
const fs = require("node:fs");
process.stdout.write(crypto.createHash("sha256").update(fs.readFileSync(process.argv[1])).digest("hex"));
' "$root/incoming/$archive_name")
printf '%s  %s\n' "$tampered" "$archive_name" > "$root/incoming/$checksum_name"
set +e
output=$(PATH="$fakebin:$PATH" \
  FAKE_PM2_STATE="$root/state" \
  FAKE_DEPLOY_ROOT="$root" \
  "$repo/scripts/deploy-remote.sh" deploy \
  "$root" "$release_id" "$archive_name" "$checksum_name" \
  "$expected_sha256" mb-admin 5 auto 1 1 2>&1)
status=$?
set -e
[[ $status -ne 0 ]]
grep -q 'checksum file does not match the SHA256 supplied by the publisher' <<<"$output"
[[ ! -e "$root/current" && ! -L "$root/current" ]]
echo '[deploy-test] publisher hash integrity check passed'

# Secrets file permissions are enforced before deployment.
root=$(new_root env-mode)
chmod 644 "$root/.env"
set +e
output=$(PATH="$fakebin:$PATH" \
  FAKE_PM2_STATE="$root/state" \
  FAKE_DEPLOY_ROOT="$root" \
  "$repo/scripts/deploy-remote.sh" deploy \
  "$root" "$release_id" "$archive_name" "$checksum_name" \
  "$expected_sha256" mb-admin 5 auto 1 1 2>&1)
status=$?
set -e
[[ $status -ne 0 ]]
grep -q 'must not be accessible by group or others' <<<"$output"
echo '[deploy-test] .env permission gate passed'

# A failed pm2 save must roll back and then persist the old reboot state.
root=$(new_root pm2-save-fail)
add_old_release "$root" old-release
add_old_release "$root" older-release
ln -s releases/old-release "$root/current"
ln -s releases/older-release "$root/previous"
touch "$root/state/app"
set +e
output=$(PATH="$fakebin:$PATH" \
  FAKE_PM2_STATE="$root/state" \
  FAKE_DEPLOY_ROOT="$root" \
  FAKE_PM2_SAVE_FAIL_AT=1 \
  "$repo/scripts/deploy-remote.sh" deploy \
  "$root" "$release_id" "$archive_name" "$checksum_name" \
  "$expected_sha256" mb-admin 5 auto 1 1 2>&1)
status=$?
set -e
[[ $status -ne 0 ]]
grep -q 'pm2 save failed after successful activation; rollback to old-release succeeded' <<<"$output"
[[ $(readlink "$root/current") == 'releases/old-release' ]]
[[ $(readlink "$root/previous") == 'releases/older-release' ]]
[[ $(<"$root/state/save-count") == 2 ]]
[[ ! -e "$root/releases/$release_id" ]]
echo '[deploy-test] PM2 save failure rollback passed'

printf '%s\n' '[deploy-test] all simulated remote deployment branches passed'
