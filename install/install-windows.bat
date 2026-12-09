@echo off
setlocal
echo ============================================================
echo   AutoEdit 1-Klik - Installer Plugin Adobe Premiere Pro
echo ============================================================
echo.

set "EXT_ID=com.figernussy.autoedit"
set "TARGET_DIR=%APPDATA%\Adobe\CEP\extensions\%EXT_ID%"
set "SRC_DIR=%~dp0.."

echo [1/2] Mengaktifkan PlayerDebugMode untuk CEP (CSXS 9 - 13)...
for %%V in (9 10 11 12 13) do (
    reg add "HKCU\Software\Adobe\CSXS.%%V" /v PlayerDebugMode /t REG_SZ /d 1 /f >nul 2>&1
)

echo [2/2] Menyalin file plugin ke:
echo       %TARGET_DIR%
if exist "%TARGET_DIR%" (
    rmdir /s /q "%TARGET_DIR%"
)
mkdir "%TARGET_DIR%" >nul 2>&1

xcopy "%SRC_DIR%\CSXS" "%TARGET_DIR%\CSXS\" /E /I /Y >nul
xcopy "%SRC_DIR%\client" "%TARGET_DIR%\client\" /E /I /Y >nul
xcopy "%SRC_DIR%\host" "%TARGET_DIR%\host\" /E /I /Y >nul
if exist "%SRC_DIR%\.debug" (
    copy "%SRC_DIR%\.debug" "%TARGET_DIR%\.debug" /Y >nul
)

echo.
echo ============================================================
echo   INSTALASI SELESAI!
echo   1. Tutup dan buka ulang Adobe Premiere Pro.
echo   2. Buka menu: Window ^> Extensions ^> AutoEdit 1-Klik
echo ============================================================
echo.
pause
