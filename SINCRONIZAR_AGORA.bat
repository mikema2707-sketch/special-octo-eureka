@echo off
chcp 65001 >nul
title ApexStats v4.3 - Sincronizacao Rapida (9 APIs)
cd /d "%~dp0"
where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERRO] Node.js nao encontrado!
  pause
  exit /b 1
)
echo A recolher jogos REAIS com todas as APIs gratuitas...
node collector.js 14
echo.
pause
