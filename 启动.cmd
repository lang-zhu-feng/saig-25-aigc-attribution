@echo off
setlocal
cd /d "%~dp0"
set PYTHONUTF8=1
if defined APP_PY goto run
if exist ".venv\Scripts\python.exe" (
  set "APP_PY=.venv\Scripts\python.exe"
  goto run
)
set "APP_PY=python"
:run
"%APP_PY%" -B launch.py
if errorlevel 1 (
  echo Check Python 3.12 and Pillow. See README.md
  if not defined SAIG_HEADLESS pause
  exit /b 1
)
