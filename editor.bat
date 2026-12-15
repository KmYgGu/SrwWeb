@echo off
rem SRW editor launcher: starts the dev server (if needed) and opens the editors.
cd /d "%~dp0"

if not exist node_modules call npm install

netstat -ano | findstr /R /C:":5173 .*LISTENING" >nul
if not errorlevel 1 goto open

echo Starting dev server on port 5173...
start "SRW dev server - close this window to stop" cmd /k npm run dev -- --port 5173 --strictPort

:wait
timeout /t 1 /nobreak >nul
netstat -ano | findstr /R /C:":5173 .*LISTENING" >nul
if errorlevel 1 goto wait

:open
start "" "http://localhost:5173/SrwWeb/fx-tool.html"
start "" "http://localhost:5173/SrwWeb/map-tool.html"
exit /b