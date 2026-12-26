@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo May chua co Node.js. Trang tai se mo ra: tai ban LTS, cai xong roi chay lai file nay.
  start "" https://nodejs.org
  pause
  exit /b 1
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
start "" cmd /c "timeout /t 3 >nul & start chrome http://localhost:3000"
echo Giu cua so nay mo trong suot cuoc hop.
call npm start
pause
