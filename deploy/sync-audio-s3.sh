#!/usr/bin/env bash
# Syncs frontend/public/audio/ assets to S3 with immutable track caching and short-TTL manifest.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
AUDIO_DIR="${REPO_ROOT}/frontend/public/audio"

TAPRI_MEDIA_BUCKET="${1:-${TAPRI_MEDIA_BUCKET:-}}"
TAPRI_MEDIA_BUCKET="${TAPRI_MEDIA_BUCKET#s3://}"
TAPRI_MEDIA_BUCKET="${TAPRI_MEDIA_BUCKET%/}"

if [[ -z "${TAPRI_MEDIA_BUCKET}" ]]; then
  echo "ERROR: TAPRI_MEDIA_BUCKET is required (env var or first positional argument)." >&2
  echo "Usage: TAPRI_MEDIA_BUCKET=tapri-fm-media-prod ./deploy/sync-audio-s3.sh" >&2
  exit 1
fi

if ! command -v aws >/dev/null 2>&1; then
  echo "ERROR: aws CLI is not installed or not in PATH." >&2
  exit 1
fi

if [[ ! -d "${AUDIO_DIR}" ]]; then
  echo "ERROR: Audio directory not found: ${AUDIO_DIR}" >&2
  exit 1
fi

if [[ ! -f "${AUDIO_DIR}/manifest.json" ]]; then
  echo "ERROR: manifest.json not found in ${AUDIO_DIR}" >&2
  exit 1
fi

AWS_ARGS=()
if [[ -n "${AWS_REGION:-}" ]]; then
  AWS_ARGS+=(--region "${AWS_REGION}")
fi

S3_PREFIX="${S3_AUDIO_PREFIX:-}"
S3_PREFIX="${S3_PREFIX#/}"
S3_PREFIX="${S3_PREFIX%/}"
if [[ -n "${S3_PREFIX}" ]]; then
  TARGET_BASE="s3://${TAPRI_MEDIA_BUCKET}/${S3_PREFIX}"
else
  TARGET_BASE="s3://${TAPRI_MEDIA_BUCKET}"
fi

echo "[sync-audio-s3] Syncing tracks/ and ambient/ to ${TARGET_BASE}..."

for subdir in tracks ambient; do
  src_dir="${AUDIO_DIR}/${subdir}"
  if [[ -d "${src_dir}" ]]; then
    mp3_count="$(find "${src_dir}" -maxdepth 2 -type f -name '*.mp3' | wc -l | tr -d ' ')"
    if [[ "${mp3_count}" -eq 0 ]]; then
      echo "[sync-audio-s3] Note: no .mp3 files found under ${src_dir}; running no-op sync."
    fi
    aws s3 sync "${src_dir}/" "${TARGET_BASE}/${subdir}/" \
      ${AWS_ARGS[@]+"${AWS_ARGS[@]}"} \
      --exclude "*" \
      --include "*.mp3" \
      --cache-control "public, max-age=31536000, immutable" \
      --content-type "audio/mpeg" \
      --metadata-directive REPLACE
  fi
done

echo "[sync-audio-s3] Uploading manifest.json with 60s cache TTL..."
aws s3 cp "${AUDIO_DIR}/manifest.json" "${TARGET_BASE}/manifest.json" \
  ${AWS_ARGS[@]+"${AWS_ARGS[@]}"} \
  --cache-control "public, max-age=60" \
  --content-type "application/json" \
  --metadata-directive REPLACE

echo "[sync-audio-s3] Audio sync complete."
