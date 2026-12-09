#!/usr/bin/env bash
set -euo pipefail

echo "============================================================"
echo "  AutoEdit 1-Klik - Uninstaller Plugin Adobe Premiere Pro"
echo "============================================================"
echo

EXT_ID="com.figernussy.autoedit"
TARGET_DIR="$HOME/Library/Application Support/Adobe/CEP/extensions/$EXT_ID"

if [ -d "$TARGET_DIR" ]; then
  rm -rf "$TARGET_DIR"
  echo "Plugin berhasil dihapus dari:"
  echo "  $TARGET_DIR"
else
  echo "Plugin tidak ditemukan di:"
  echo "  $TARGET_DIR"
fi

echo
echo "Tutup dan buka ulang Adobe Premiere Pro untuk menerapkan perubahan."
