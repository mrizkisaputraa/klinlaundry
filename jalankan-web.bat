@echo off
setlocal
cd /d "%~dp0"

echo KlinLaundry: http://localhost:3000
start "" "http://localhost:3000"

where py >nul 2>nul
if %errorlevel%==0 (
  py -m http.server 3000 --bind 127.0.0.1
) else (
  python -m http.server 3000 --bind 127.0.0.1
)

echo.
echo Server berhenti. Tekan tombol apa saja untuk menutup jendela ini.
pause >nul
