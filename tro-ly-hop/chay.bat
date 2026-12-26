@echo off
chcp 65001 >nul
title Tro ly hop
cd /d "%~dp0"
if exist "%~dp0node\node.exe" set "PATH=%~dp0node;%PATH%"
where node >nul 2>nul
if errorlevel 1 (
  echo May chua co Node.js. Chay lai lenh cai dat trong README.
  pause
  exit /b 1
)
curl -s -o nul http://localhost:3000/api/he-thong
if not errorlevel 1 (
  echo Tro ly hop dang chay san, mo lai trang.
  start "" chrome http://localhost:3000
  exit /b 0
)
if not exist node_modules (
  echo Lan dau chay: dang cai thu vien, doi mot chut...
  call npm install --omit=dev
  if errorlevel 1 (
    echo Cai khong duoc. Kiem tra mang roi chay lai.
    pause
    exit /b 1
  )
)
if not defined TLH_KHONG_HOI start "" /min cmd /c "ping -n 4 127.0.0.1 >nul & start chrome http://localhost:3000"
echo Giu cua so nay mo trong suot cuoc hop.
node --env-file-if-exists=.env src/server.js
pause
