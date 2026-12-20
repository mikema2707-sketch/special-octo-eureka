@echo off
chcp 65001 >nul
title ApexStats v4.3 - Servidor Node.js (9 APIs Gratuitas)
cd /d "%~dp0"
echo =======================================================
echo   ApexStats v4.3 - A iniciar servidor Node.js...
echo =======================================================
where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERRO] Node.js nao encontrado!
  echo Instala o Node.js LTS (18+) em: https://nodejs.org/
  pause
  exit /b 1
)
start "" /b cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:3000"
node server.js
pause
