@echo off
setlocal
echo ============================================================
echo   AutoEdit 1-Klik - Uninstaller Plugin Adobe Premiere Pro
echo ============================================================
echo.

set "EXT_ID=com.figernussy.autoedit"
set "TARGET_DIR=%APPDATA%\Adobe\CEP\extensions\%EXT_ID%"

if exist "%TARGET_DIR%" (
    rmdir /s /q "%TARGET_DIR%"
    echo Plugin berhasil dihapus dari:
    echo %TARGET_DIR%
) else (
    echo Plugin tidak ditemukan di:
    echo %TARGET_DIR%
)

echo.
echo Tutup dan buka ulang Adobe Premiere Pro untuk menerapkan perubahan.
echo.
pause
