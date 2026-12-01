@echo off
rem Kinetix studio Django API + admin on port 6110 (waitress = production WSGI server that runs on Windows)
cd /d "%~dp0..\.."
".venv\Scripts\waitress-serve.exe" --listen=127.0.0.1:6110 --threads=8 --channel-timeout=120 config.wsgi:application
