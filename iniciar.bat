@echo off
chcp 65001 >nul
echo === Engram ===
docker compose up -d || (echo. & echo O Docker Desktop precisa estar ABERTO e rodando. Abra ele, espere ficar verde e rode de novo. & pause & exit /b 1)
echo Aguardando o banco ficar pronto...
timeout /t 8 /nobreak >nul
cd backend
call .venv\Scripts\activate.bat
echo Servidor iniciando. Abra http://localhost:8000 (deixe esta janela aberta).
start "" cmd /c "timeout /t 5 >/dev/null & start http://localhost:8000"
uvicorn app.main:app --host 0.0.0.0 --port 8000
echo.
echo O servidor parou. Leia o erro acima.
pause
