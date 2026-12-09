@echo off
rem Weekmenu launcher for Windows: double-click to start the app in your browser.
setlocal
cd /d "%~dp0"
title Weekmenu

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is niet gevonden. Installeer Node.js 20 of nieuwer via https://nodejs.org en probeer opnieuw.
  pause
  exit /b 1
)

if not exist "node_modules\" (
  echo Eerste start: onderdelen installeren...
  call npm install
  if errorlevel 1 (
    echo Installeren is mislukt.
    pause
    exit /b 1
  )
)

set "OPEN=--open"
if /i "%~1"=="--no-open" set "OPEN="

echo Weekmenu start op http://127.0.0.1:5183  (sluit dit venster om te stoppen)
call npm run dev -- %OPEN%
if errorlevel 1 (
  echo.
  echo Weekmenu kon niet starten. Draait het al? Open dan http://127.0.0.1:5183
  pause
)
endlocal
