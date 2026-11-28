@echo off
if "%~1"=="" (
  set /p "FILE=Drag file video/GIF/gambar ke sini: "
  node "%~dp0personal.js" "%FILE%"
) else (
  node "%~dp0personal.js" %*
)
pause
