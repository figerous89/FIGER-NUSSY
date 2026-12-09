#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const pkg = require("../package.json");
const rootDir = path.resolve(__dirname, "..");
const distDir = path.join(rootDir, "dist");
const extId = "com.figernussy.autoedit";
const bundleName = "AutoEdit-1-Klik-PremierePro";
const bundleDir = path.join(distDir, bundleName);
const pluginDir = path.join(bundleDir, extId);
const zipName = `${bundleName}-v${pkg.version}.zip`;
const zipPath = path.join(distDir, zipName);

const runtimeItems = ["CSXS", "client", "host", ".debug"];

fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(pluginDir, { recursive: true });

// 1. Salin file runtime plugin ke folder com.figernussy.autoedit/
for (const item of runtimeItems) {
    const src = path.join(rootDir, item);
    const dest = path.join(pluginDir, item);
    if (fs.existsSync(src)) {
        fs.cpSync(src, dest, { recursive: true });
    }
}

// 2. Buat installer & uninstaller 1-klik di root paket ZIP (CRLF untuk Windows, LF+exec untuk macOS)
const installWin = [
    "@echo off",
    "setlocal",
    "echo ============================================================",
    "echo   AutoEdit 1-Klik - Installer Plugin Adobe Premiere Pro",
    "echo ============================================================",
    "echo.",
    `set "EXT_ID=${extId}"`,
    'set "TARGET_DIR=%APPDATA%\\Adobe\\CEP\\extensions\\%EXT_ID%"',
    'set "SRC_DIR=%~dp0%EXT_ID%"',
    "",
    'if not exist "%SRC_DIR%\\CSXS\\manifest.xml" (',
    "    echo [ERROR] Folder plugin tidak ditemukan. Pastikan seluruh isi ZIP sudah diekstrak!",
    "    pause",
    "    exit /b 1",
    ")",
    "",
    "echo [1/2] Mengaktifkan PlayerDebugMode untuk CEP (CSXS 9 - 13)...",
    "for %%V in (9 10 11 12 13) do (",
    '    reg add "HKCU\\Software\\Adobe\\CSXS.%%V" /v PlayerDebugMode /t REG_SZ /d 1 /f >nul 2>&1',
    ")",
    "",
    "echo [2/2] Memasang plugin ke:",
    "echo       %TARGET_DIR%",
    'if exist "%TARGET_DIR%" rmdir /s /q "%TARGET_DIR%"',
    'mkdir "%TARGET_DIR%" >nul 2>&1',
    'xcopy "%SRC_DIR%" "%TARGET_DIR%\\" /E /I /Y >nul',
    "",
    "echo.",
    "echo ============================================================",
    "echo   INSTALASI SELESAI!",
    "echo   1. Tutup dan buka ulang Adobe Premiere Pro.",
    "echo   2. Buka menu: Window ^> Extensions ^> AutoEdit 1-Klik",
    "echo ============================================================",
    "echo.",
    "pause",
    ""
].join("\r\n");

const uninstallWin = [
    "@echo off",
    "setlocal",
    "echo ============================================================",
    "echo   AutoEdit 1-Klik - Uninstaller Plugin Adobe Premiere Pro",
    "echo ============================================================",
    "echo.",
    `set "TARGET_DIR=%APPDATA%\\Adobe\\CEP\\extensions\\${extId}"`,
    'if exist "%TARGET_DIR%" (',
    '    rmdir /s /q "%TARGET_DIR%"',
    "    echo Plugin berhasil dihapus dari %TARGET_DIR%",
    ") else (",
    "    echo Plugin tidak ditemukan di %TARGET_DIR%",
    ")",
    "echo.",
    "echo Tutup dan buka ulang Adobe Premiere Pro.",
    "pause",
    ""
].join("\r\n");

const installMac = `#!/usr/bin/env bash
set -euo pipefail

echo "============================================================"
echo "  AutoEdit 1-Klik - Installer Plugin Adobe Premiere Pro"
echo "============================================================"
echo

EXT_ID="${extId}"
TARGET_DIR="$HOME/Library/Application Support/Adobe/CEP/extensions/$EXT_ID"
SCRIPT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
SRC_DIR="$SCRIPT_DIR/$EXT_ID"

if [ ! -f "$SRC_DIR/CSXS/manifest.xml" ]; then
  echo "[ERROR] Folder plugin tidak ditemukan. Pastikan seluruh isi ZIP sudah diekstrak!"
  exit 1
fi

echo "[1/2] Mengaktifkan PlayerDebugMode untuk CEP (CSXS 9 - 13)..."
for ver in 9 10 11 12 13; do
  defaults write "com.adobe.CSXS.\${ver}" PlayerDebugMode 1
done

echo "[2/2] Memasang plugin ke:"
echo "      $TARGET_DIR"
rm -rf "$TARGET_DIR"
mkdir -p "$(dirname "$TARGET_DIR")"
cp -R "$SRC_DIR" "$TARGET_DIR"

echo
echo "============================================================"
echo "  INSTALASI SELESAI!"
echo "  1. Tutup dan buka ulang Adobe Premiere Pro."
echo "  2. Buka menu: Window > Extensions > AutoEdit 1-Klik"
echo "============================================================"
echo
read -n 1 -s -r -p "Tekan tombol apa saja untuk menutup..."
echo
`;

const uninstallMac = `#!/usr/bin/env bash
set -euo pipefail

EXT_ID="${extId}"
TARGET_DIR="$HOME/Library/Application Support/Adobe/CEP/extensions/$EXT_ID"

if [ -d "$TARGET_DIR" ]; then
  rm -rf "$TARGET_DIR"
  echo "Plugin berhasil dihapus dari: $TARGET_DIR"
else
  echo "Plugin tidak ditemukan di: $TARGET_DIR"
fi

echo "Tutup dan buka ulang Adobe Premiere Pro."
read -n 1 -s -r -p "Tekan tombol apa saja untuk menutup..."
echo
`;

const caraInstallTxt = `================================================================
  AUTOEDIT 1-KLIK v${pkg.version} — PLUGIN ADOBE PREMIERE PRO
================================================================

Kompatibel dengan Adobe Premiere Pro CC 2020 - 2026+ (Windows & macOS)

----------------------------------------------------------------
CARA INSTALL CEPAT (1-KLIK)
----------------------------------------------------------------
1. EKSTRAK (Unzip) seluruh isi file ZIP ini ke sebuah folder.
2. Tutup Adobe Premiere Pro terlebih dahulu.
3. Jalankan installer sesuai sistem operasi Anda:

   [WINDOWS]
   - Klik 2x file: INSTALL-WINDOWS.bat

   [macOS]
   - Klik kanan file: INSTALL-MACOS.command -> pilih "Open"
     (atau jalankan di Terminal: ./INSTALL-MACOS.command)

4. Buka kembali Adobe Premiere Pro.
5. Buka panel plugin melalui menu:
   Window > Extensions > AutoEdit 1-Klik

----------------------------------------------------------------
FITUR UTAMA (1-KLIK)
----------------------------------------------------------------
- AUTO EDIT PENUH  : Potong hening + rapatkan + zoom dinamis otomatis
- Potong Hening    : Hapus bagian diam / dead air secara otomatis
- Zoom Dinamis     : Punch-in bergantian (100% <-> 112%) tiap klip
- Auto Beat Video  : Pilih/drag lagu (.mp3/.wav/.m4a), deteksi BPM &
                     beat, lalu susun/potong video tepat ikut irama lagu
- Rapatkan & Halus : Tutup celah kosong + transisi audio halus

Catatan Format Audio:
- File .wav langsung jalan tanpa aplikasi tambahan.
- Untuk file .mp4 / .mov / .mp3 / .m4a / .aac, pastikan FFmpeg terpasang:
  * Windows : winget install Gyan.FFmpeg
  * macOS   : brew install ffmpeg
`;

fs.writeFileSync(path.join(bundleDir, "INSTALL-WINDOWS.bat"), installWin, "utf8");
fs.writeFileSync(path.join(bundleDir, "UNINSTALL-WINDOWS.bat"), uninstallWin, "utf8");
fs.writeFileSync(path.join(bundleDir, "INSTALL-MACOS.command"), installMac, { encoding: "utf8", mode: 0o755 });
fs.writeFileSync(path.join(bundleDir, "UNINSTALL-MACOS.command"), uninstallMac, { encoding: "utf8", mode: 0o755 });
fs.writeFileSync(path.join(bundleDir, "CARA-INSTALL.txt"), caraInstallTxt, "utf8");

// 3. Kemas menjadi file .zip siap download
execFileSync("zip", ["-rq", zipPath, bundleName], { cwd: distDir });

const stat = fs.statSync(zipPath);
console.log(`Plugin siap download berhasil dibuat:`);
console.log(`  Folder : ${bundleDir}`);
console.log(`  ZIP    : ${zipPath} (${(stat.size / 1024).toFixed(1)} KB)`);
