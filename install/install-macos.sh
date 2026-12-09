#!/usr/bin/env bash
set -euo pipefail

echo "============================================================"
echo "  AutoEdit 1-Klik - Installer Plugin Adobe Premiere Pro"
echo "============================================================"
echo

EXT_ID="com.figernussy.autoedit"
TARGET_DIR="$HOME/Library/Application Support/Adobe/CEP/extensions/$EXT_ID"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

echo "[1/2] Mengaktifkan PlayerDebugMode untuk CEP (CSXS 9 - 13)..."
for ver in 9 10 11 12 13; do
  defaults write "com.adobe.CSXS.${ver}" PlayerDebugMode 1
done

echo "[2/2] Menyalin file plugin ke:"
echo "      $TARGET_DIR"
rm -rf "$TARGET_DIR"
mkdir -p "$TARGET_DIR"

cp -R "$SRC_DIR/CSXS" "$TARGET_DIR/CSXS"
cp -R "$SRC_DIR/client" "$TARGET_DIR/client"
cp -R "$SRC_DIR/host" "$TARGET_DIR/host"
if [ -f "$SRC_DIR/.debug" ]; then
  cp "$SRC_DIR/.debug" "$TARGET_DIR/.debug"
fi

echo
echo "============================================================"
echo "  INSTALASI SELESAI!"
echo "  1. Tutup dan buka ulang Adobe Premiere Pro."
echo "  2. Buka menu: Window > Extensions > AutoEdit 1-Klik"
echo "============================================================"
