@echo off
chcp 65001 >nul
echo === Engram: mudanca para a nuvem (banco + arquivos) ===
echo O Docker Desktop precisa estar aberto.
docker compose up -d >nul || (echo Abra o Docker Desktop e rode de novo. & pause & exit /b 1)
timeout /t 5 /nobreak >nul
cd backend
call .venv\Scripts\activate.bat
python -m app.mudar_para_nuvem
echo.
pause
