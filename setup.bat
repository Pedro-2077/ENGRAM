@echo off
chcp 65001 >nul
echo === Engram: instalacao (so na primeira vez) ===
where docker >nul 2>nul || (echo Falta o Docker Desktop. Instale em https://www.docker.com/products/docker-desktop e rode de novo. & pause & exit /b 1)
where python >nul 2>nul || (echo Falta o Python 3.11 ou mais novo. & pause & exit /b 1)
where npm >nul 2>nul || (echo Falta o Node.js 20 ou mais novo. & pause & exit /b 1)

echo [1/4] Subindo o banco PostgreSQL...
docker compose up -d || (echo O Docker Desktop precisa estar aberto. & pause & exit /b 1)

echo [2/4] Instalando o backend...
cd backend
if not exist .venv python -m venv .venv
call .venv\Scripts\activate.bat
pip install -r requirements.txt || (pause & exit /b 1)
if not exist .env copy .env.example .env >nul
cd ..

echo [3/4] Instalando e compilando o frontend...
cd frontend
call npm install || (pause & exit /b 1)
call npm run build || (pause & exit /b 1)
cd ..

echo [4/4] Pronto.
echo Abra backend\.env e coloque sua chave em GEMINI_API_KEY (veja o LEIAME.md). Depois use o iniciar.bat.
pause
