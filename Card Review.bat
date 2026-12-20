@echo off
setlocal
cd /d "%~dp0"
title Card Review
where python >nul 2>nul
if %errorlevel%==0 (
  python -X utf8 scripts\card_review\server.py %*
) else (
  py -3 -X utf8 scripts\card_review\server.py %*
)
if errorlevel 1 pause
