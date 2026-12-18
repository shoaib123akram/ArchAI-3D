@echo off
cd /d "%~dp0"
if not exist ".runtime\python\python.exe" goto setup
if not exist "static\vendor\three\build\three.module.js" goto setup
".runtime\python\python.exe" -c "import flask, ortools, dotenv" >nul 2>&1
if errorlevel 1 goto setup
goto run
:setup
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Setup.ps1"
if errorlevel 1 goto failed
:run
".runtime\python\python.exe" app.py
:failed
if errorlevel 1 pause
