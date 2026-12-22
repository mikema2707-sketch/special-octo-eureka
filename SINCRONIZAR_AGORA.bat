@echo off
chcp 65001 >nul
title ApexStats v4.8 - Sincronizacao Rapida
cd /d "%~dp0"
node collector.js 14
pause
