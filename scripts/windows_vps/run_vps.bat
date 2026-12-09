@echo off
REM InuYasha VPS Overflow launcher: auto-restarts node after remote update from adnim.html.
REM Usage: copy this file next to server.js (or run from repo root) and double-click.
cd /d "%~dp0..\.."
set INU_VPS_OVERFLOW_ONLY=1
set INU_SUPERVISED=1
:loop
echo [%date% %time%] Starting InuYasha VPS node...
node server.js
echo [%date% %time%] Node exited (code %errorlevel%), restarting in 3s... (Ctrl+C to stop)
timeout /t 3 /nobreak >nul
goto loop
