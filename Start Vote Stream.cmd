@echo off
setlocal
cd /d "%~dp0"
if exist "%~dp0dist\desktop\Vote Stream Studio-win32-x64\Vote Stream Studio.exe" (
  start "" "%~dp0dist\desktop\Vote Stream Studio-win32-x64\Vote Stream Studio.exe"
  exit /b
)
if exist "%~dp0node_modules\electron\dist\electron.exe" (
  set ELECTRON_RUN_AS_NODE=
  start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0."
  exit /b
)
echo The desktop app has not been built yet.
echo Extract the desktop ZIP and open Vote Stream Studio.exe,
echo or run npm install and npm start from this source folder.
pause
