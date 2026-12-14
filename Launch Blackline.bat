@echo off
title Blackline
cd /d "%~dp0"

rem --- Opened straight from the .zip? Windows then runs this file on its own, without the app. ---
if not exist "package.json" (
  echo.
  echo  Blackline's files are not next to this launcher.
  echo.
  echo  If you opened the downloaded .zip, extract it first:
  echo    right-click the .zip  -^>  Extract All  -^>  Extract
  echo  then open the extracted folder and double-click "Launch Blackline.bat" there.
  echo.
  pause
  exit /b 1
)

where npm >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js is not installed. Download the LTS version from https://nodejs.org,
  echo  install it with the default options, then run this launcher again.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules\electron\package.json" (
  echo First run: installing Blackline. This takes a minute...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo.
    echo  Installing failed. Check your internet connection and run this launcher again.
    pause
    exit /b 1
  )
)
if not exist "node_modules\electron\dist\electron.exe" (
  echo Downloading the Electron runtime...
  node node_modules\electron\install.js
  if errorlevel 1 (
    echo.
    echo  Downloading Electron failed. Check your internet connection and run this launcher again.
    pause
    exit /b 1
  )
)

rem --- Only one Blackline can run at a time; a second copy just brings the first one forward. ---
tasklist /fi "imagename eq electron.exe" /fo csv /nh 2>nul | find /i "electron.exe" >nul
if not errorlevel 1 (
  echo.
  echo  Blackline ^(or another Electron app^) is already running.
  echo  If no Blackline window appears, close the other copy first: right-click its icon
  echo  in the taskbar and choose Close window, or press Ctrl+Shift+H to show it.
  echo.
  timeout /t 6 >nul
)

start "" "node_modules\electron\dist\electron.exe" .
