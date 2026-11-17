# Engram no servidor (Railway): um container só, com o servidor (FastAPI) que também entrega as telas.

# 1) monta as telas (frontend/dist)
FROM node:22-slim AS telas
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# 2) o servidor
FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app/backend
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/ ./
COPY --from=telas /app/frontend/dist /app/frontend/dist
# 1 processo só: o limite de tentativas de login fica na memória do processo
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --workers 1"]
