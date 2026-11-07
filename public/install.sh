#!/usr/bin/env bash
# xsnapshot installer — Linux.
# Clones the public collector (VeigaPunk/xsnapshot-pc) and runs it locally.
# The collector writes snapshot.json and REPORT.md. It does not upload.
set -euo pipefail

# Release pin is intentionally unset: no published collector release was verified.
# Set both from an independently verified existing tag before enabling distribution.
COLLECTOR_TAG=""
COLLECTOR_COMMIT=""
REPO_URL="https://github.com/VeigaPunk/xsnapshot-pc.git"
if [[ -z "${COLLECTOR_TAG}" || ! "${COLLECTOR_COMMIT}" =~ ^[0-9a-f]{40}$ ]]; then
  echo "Installer unavailable: a verified tagged collector release has not been pinned." >&2
  echo "Nothing was downloaded, executed, or uploaded." >&2
  exit 1
fi
DEST="${XSNAPSHOT_DIR:-${PWD}/xsnapshot-pc}"
SNAP_ID="$(date +%Y-%m-%d)"

if ! command -v git >/dev/null 2>&1; then
  echo "git is required to fetch the collector." >&2
  exit 1
fi
if ! command -v python3 >/dev/null 2>&1; then
  echo "python3 is required. The collector uses the Python standard library only." >&2
  exit 1
fi

fail() {
  echo "$*" >&2
  exit 1
}

# Require a valid tag name, not an option, branch fallback or revision expression.
git check-ref-format "refs/tags/${COLLECTOR_TAG}" >/dev/null 2>&1 ||
  fail "Invalid collector release tag. Nothing was downloaded or executed."

if [[ -L "${DEST}" ]]; then
  fail "Refusing to use a symlink as the collector destination."
elif [[ -d "${DEST}/.git" ]]; then
  : # Verify both existing and newly cloned checkouts below.
elif [[ -e "${DEST}" ]]; then
  fail "Refusing to use ${DEST}: it exists and is not a git checkout. Set XSNAPSHOT_DIR to a new, nonexistent path."
else
  git clone --depth 1 --branch "${COLLECTOR_TAG}" -- "${REPO_URL}" "${DEST}"
fi

# Check command success separately: a failed status command must never mean clean.
origin="$(git -C "${DEST}" remote get-url origin)" || fail "Cannot verify collector origin."
[[ "${origin}" == "${REPO_URL}" ]] || fail "Collector origin differs from the official repository."
head="$(git -C "${DEST}" rev-parse --verify HEAD)" || fail "Cannot verify collector commit."
[[ "${head}" == "${COLLECTOR_COMMIT}" ]] || fail "Collector checkout does not match the pinned commit. Nothing was executed."
tag_commit="$(git -C "${DEST}" rev-parse --verify "refs/tags/${COLLECTOR_TAG}^{commit}")" ||
  fail "Cannot verify collector release tag. Nothing was executed."
[[ "${tag_commit}" == "${COLLECTOR_COMMIT}" ]] || fail "Collector tag does not match the pinned commit. Nothing was executed."
status="$(git -C "${DEST}" status --porcelain --untracked-files=all)" || fail "Cannot verify collector worktree status. Nothing was executed."
[[ -z "${status}" ]] || fail "Refusing to execute a dirty collector checkout. Preserve your changes and use a new XSNAPSHOT_DIR."

snap_dir="${DEST}/snapshots/${SNAP_ID}"
snapshot_complete() {
  [[ -f "${snap_dir}/data/snapshot.json" && -f "${snap_dir}/REPORT.md" && -f "${snap_dir}/ARTIFACTS.sha256" ]]
}
if [[ -e "${snap_dir}" && "${XSNAPSHOT_FORCE:-}" != "1" ]]; then
  if ! snapshot_complete; then
    fail "Today's snapshot is incomplete: ${snap_dir}. Preserve it before deliberately recapturing with XSNAPSHOT_FORCE=1."
  fi
  echo "Snapshot already exists: ${snap_dir}"
  echo "  ${snap_dir}/data/snapshot.json"
  echo "  ${snap_dir}/REPORT.md"
  echo "Nothing was uploaded. Set XSNAPSHOT_FORCE=1 to recapture today."
  exit 0
fi

args=(collect)
if [[ "${XSNAPSHOT_FORCE:-}" == "1" ]]; then
  args+=(--force)
fi

(
  cd "${DEST}"
  bash ./bin/xsnapshot "${args[@]}"
)

snapshot_complete || fail "Collector did not produce a complete snapshot at ${snap_dir}. Nothing was uploaded."

echo
echo "Local snapshot: ${snap_dir}"
echo "  data/snapshot.json   schema xsnapshot/v1"
echo "  REPORT.md            capture manifest"
echo "Nothing was uploaded."
echo "To preview for sharing, select the complete snapshot folder on https://xsnapshot.app."
echo "Review REPORT.md, excluded material, and the privacy findings before explicitly publishing."
echo "JSON-only imports are local previews and cannot be published."

