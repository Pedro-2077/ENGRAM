# Engram

[![CI](https://github.com/Pedro-2077/engram/actions/workflows/qualidade.yml/badge.svg)](https://github.com/Pedro-2077/engram/actions/workflows/qualidade.yml)
![Python](https://img.shields.io/badge/python-3.13-blue)
![FastAPI](https://img.shields.io/badge/FastAPI-009688)
![React](https://img.shields.io/badge/React%20%2B%20TypeScript-20232a)

A study app (installable PWA). You add a **source** (PDF, text or a topic researched on the web) and the app turns it into a summary, spaced-repetition flashcards, multiple-choice questions, mock exams and a tutor that answers **only from your source**.

> 🇧🇷 Versão em português: [README.pt-BR.md](README.pt-BR.md)

<p align="center">
  <img src="docs/img/desktop-hoje.png" width="49%" alt="Today screen: daily progress, cards to review and streak">
  <img src="docs/img/desktop-fonte.png" width="49%" alt="A source page with summary, flashcards and questions">
</p>
<p align="center">
  <img src="docs/img/desktop-cartoes.png" width="49%" alt="Flashcard review">
  <img src="docs/img/mobile-hoje.png" width="19%" alt="Mobile: Today">
  <img src="docs/img/mobile-fonte.png" width="19%" alt="Mobile: source page">
</p>

*Screenshots use a demo account with the AI in `mock` mode, so the generated text is simple on purpose.*

## What it does

- **Sources → study material:** summary by topic ("to remember" + exam pitfalls), flashcards, multiple-choice questions and open-ended questions that the AI grades by criteria.
- **Spaced repetition:** each card returns at the right time depending on how you rate it (Again / Hard / Good / Easy), with keyboard shortcuts.
- **Mock exams and error notebook:** timed exams with a per-topic breakdown; every mistake goes to a notebook until you get it right again.
- **Grounded tutor:** a chat that answers only with the content of your source and shows the passage it used (or says it isn't there).
- **English module** (texts, words, audio) and **classes** (wall, materials, assignments).
- **Works offline** as a PWA, with a mobile-first layout.

## Engineering

| | |
|---|---|
| **Backend** | FastAPI, SQLAlchemy 2, PostgreSQL (SQLite in tests), JWT sessions, S3-compatible file storage |
| **Frontend** | React, Vite, TypeScript, PWA (service worker, offline) |
| **AI** | Gemini as the main provider with NVIDIA as fallback; a `mock` provider for tests and demos |
| **Accounts & security** | e-mail confirmation, TOTP two-factor (secret encrypted at rest), login rate limiting that is proxy-aware, password rules, device management |
| **Tests** | 138 backend tests (`pytest`), no network or external database needed |
| **CI** (GitHub Actions) | server tests · frontend build · secret scan with gitleaks over the whole history · `pip-audit` and `npm audit` |
| **Delivery** | one Docker image (API + built frontend), health check, Dependabot monthly |

## Run it locally

You need Docker, Python 3.11+ and Node 20+.

```bash
docker compose up -d db                      # PostgreSQL on port 5433
cd backend
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env                         # set SECRET_KEY; AI_PROVIDER=mock works without any key
uvicorn app.main:app --reload                # API on :8000

cd ../frontend
npm ci && npm run dev                        # app on :5173
```

For real AI content, create a free key at Google AI Studio and set `GEMINI_API_KEY` in `backend/.env`.
Windows users can double-click `setup.bat` once and then `iniciar.bat`.

Tests: `cd backend && python -m pytest -q`

## Project layout

```
backend/app/     routes, accounts, AI providers, spaced repetition (srs.py), 2FA (totp.py), rate limit
backend/tests/   pytest suite
frontend/src/    React app (pages, offline, profile, English module)
docs/            deployment and offline plan
.github/         CI workflow and Dependabot
```

## License

[MIT](LICENSE)
