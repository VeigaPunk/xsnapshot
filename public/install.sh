#!/usr/bin/env bash
# xsnapshot installer — Linux.
# Clones the public collector (VeigaPunk/xsnapshot-pc) and runs it locally.
# The collector writes snapshot.json and REPORT.md. It does not upload.
set -euo pipefail

REPO_URL="${XSNAPSHOT_REPO:-https://github.com/VeigaPunk/xsnapshot-pc.git}"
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
  git -C "${DEST}" pull --ff-only
elif [[ -e "${DEST}" ]]; then
  echo "Refusing to use ${DEST}: it exists and is not a git checkout." >&2
  echo "Set XSNAPSHOT_DIR to an empty path, or remove that directory." >&2
  exit 1
else
  git clone --depth 1 "${REPO_URL}" "${DEST}"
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
