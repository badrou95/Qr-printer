@echo off
chcp 65001 >nul
title QR Print Bridge (Windows)
cd /d "%~dp0.."

echo ============================================
echo   QR Print Bridge - Demarrage Windows
echo ============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERREUR] Node.js n'est pas installe. Telechargez Node.js 22+ sur https://nodejs.org
  pause
  exit /b 1
)

if exist "bridge.config.json" (
  echo Configuration detectee : bridge.config.json
  echo Demarrage du connecteur d'imprimante...
  echo.
  call npx tsx bridge-daemon/index.ts --config ./bridge.config.json
  pause
  exit /b %errorlevel%
)

echo Imprimantes detectees sur ce PC :
echo.
call npx tsx bridge-daemon/index.ts --list-printers
echo.

set /p SERVER_URL="URL du serveur QR Print (ex: https://votre-serveur) : "
if "%SERVER_URL%"=="" (
  echo [ERREUR] URL requise.
  pause
  exit /b 1
)

set /p PAIR_CODE="Code d'association (ex: QPB-XXXXXX-XXXX) : "
if "%PAIR_CODE%"=="" (
  echo [ERREUR] Code requis.
  pause
  exit /b 1
)

set /p PRINTER_NAME="Nom exact de l'imprimante (laisser vide = auto) : "

echo.
if "%PRINTER_NAME%"=="" (
  call npx tsx bridge-daemon/index.ts --server "%SERVER_URL%" --pair "%PAIR_CODE%"
) else (
  call npx tsx bridge-daemon/index.ts --server "%SERVER_URL%" --pair "%PAIR_CODE%" --printer "%PRINTER_NAME%"
)
pause
