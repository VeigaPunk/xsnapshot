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

if [[ -d "${DEST}/.git" ]]; then
  if [[ "$(git -C "${DEST}" remote get-url origin)" != "${REPO_URL}" ||
        "$(git -C "${DEST}" rev-parse HEAD)" != "${COLLECTOR_COMMIT}" ||
        -n "$(git -C "${DEST}" status --porcelain)" ]]; then
    echo "Refusing to execute an existing checkout that differs from the verified release." >&2
    exit 1
  fi
elif [[ -e "${DEST}" ]]; then
  echo "Refusing to use ${DEST}: it exists and is not a git checkout." >&2
  echo "Set XSNAPSHOT_DIR to an empty path, or remove that directory." >&2
  exit 1
else
  git clone --depth 1 --branch "${COLLECTOR_TAG}" "${REPO_URL}" "${DEST}"
  if [[ "$(git -C "${DEST}" rev-parse HEAD)" != "${COLLECTOR_COMMIT}" ]]; then
    echo "Collector tag does not match the pinned commit. Nothing was executed." >&2
    exit 1
  fi
fi

snap_dir="${DEST}/snapshots/${SNAP_ID}"
if [[ -f "${snap_dir}/data/snapshot.json" && "${XSNAPSHOT_FORCE:-}" != "1" ]]; then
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

echo
echo "Local snapshot: ${snap_dir}"
echo "  data/snapshot.json   schema xsnapshot/v1"
echo "  REPORT.md            capture manifest"
echo "Nothing was uploaded."
echo "To share, drop data/snapshot.json on https://xsnapshot.app and publish after the redaction preview."

