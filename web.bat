@echo off
start "Stiker Suara Lokal" /min node "%~dp0serve.js"
timeout /t 2 /nobreak >nul
start "" http://localhost:4173/index.html
