@echo off
chcp 65001 >nul
title ApexStats v4.8 - Desafio Interativo (Fixar & Excluir) + 118 Ligas
cd /d "%~dp0"
where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERRO] Node.js nao encontrado! Instala em https://nodejs.org/
  pause
  exit /b 1
)
start "" /b cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:3000"
node server.js
pause
