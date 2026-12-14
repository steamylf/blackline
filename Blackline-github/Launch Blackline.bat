@echo off
title Blackline
cd /d "%~dp0"
where npm >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get the LTS version from https://nodejs.org and run this again.
  pause
  exit /b 1
)
if not exist "node_modules\electron\package.json" (
  echo First run: installing Electron. This takes a minute...
  call npm install
  if errorlevel 1 ( pause & exit /b 1 )
)
if not exist "node_modules\electron\dist\electron.exe" (
  echo Downloading the Electron runtime...
  node node_modules\electron\install.js
  if errorlevel 1 ( pause & exit /b 1 )
)
start "" "node_modules\electron\dist\electron.exe" .
