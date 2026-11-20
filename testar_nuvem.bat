@echo off
chcp 65001 >nul
echo === Engram: teste da nuvem (Neon) ===
cd backend
call .venv\Scripts\activate.bat
python -m app.testar_nuvem
echo.
pause
