@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
set "OPEN_ACCOUNT=1"
call ".\启动.cmd"

