#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SLUG="barion-full-pixel-woocommerce"
DIST_DIR="${ROOT_DIR}/dist"
STAGE_DIR="${DIST_DIR}/${SLUG}"
ZIP_PATH="${DIST_DIR}/${SLUG}.zip"

rm -rf "${DIST_DIR}"
mkdir -p "${STAGE_DIR}/assets/js"

cp "${ROOT_DIR}/barion-full-pixel-woocommerce.php" "${STAGE_DIR}/"
cp "${ROOT_DIR}/assets/js/barion-full-pixel.js" "${STAGE_DIR}/assets/js/"
cp "${ROOT_DIR}/readme.txt" "${STAGE_DIR}/"
cp "${ROOT_DIR}/LICENSE" "${STAGE_DIR}/"
cp "${ROOT_DIR}/CHANGELOG.md" "${STAGE_DIR}/"

(
  cd "${DIST_DIR}"
  zip -r -X "${ZIP_PATH}" "${SLUG}" -x "*.DS_Store"
)

rm -rf "${STAGE_DIR}"
echo "Built release artifact: ${ZIP_PATH}"
ls -lh "${ZIP_PATH}"
