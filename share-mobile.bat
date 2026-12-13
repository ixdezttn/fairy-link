@echo off
chcp 65001 >nul
echo [1/3] 正在打包最新前端畫面...
cd /d "%~dp0client"
call npm run build
if errorlevel 1 pause & exit /b 1

echo [2/3] 正在啟動遊戲與對戰伺服器 (Port 2567)...
cd /d "%~dp0server"
start "Fairy Link Server" cmd /k "npm start"
timeout /t 2 >nul

echo [3/3] 正在建立公開手機連線網址 (請複製下方出現的 https://xxxx.trycloudflare.com 網址)...
call npx cloudflared tunnel --url http://localhost:2567
pause
