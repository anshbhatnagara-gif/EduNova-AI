# EduNova AI

Full-stack AI-powered student workspace built with **React + TypeScript + Vite**, an **Express + TypeScript API gateway** (`server/`), Supabase Auth, Dual Cloud AI (**Groq + Gemini**), and **EduNova NeuroCore** (`neurocore/`, an API-key-independent Python FastAPI microservice).

---

## Architecture Overview

- **Frontend (`src/`)**: React 19 + Vite UI running on `http://localhost:5173`. Proxies `/api/*` requests to Express (`http://localhost:3001`). Only receives `VITE_*` / `NEXT_PUBLIC_*` variables.
- **Express Backend (`server/`)**: API Gateway on `http://127.0.0.1:3001` handling Auth verification, Rate Limiting, Groq + Gemini Dual AI orchestration (`/api/ai`, `/api/pdf`, `/api/notes`, `/api/quiz`), and internal communication with NeuroCore (`/api/health`).
- **NeuroCore Service (`neurocore/`)**: FastAPI microservice on `http://127.0.0.1:8001` authenticating internal Express calls via `X-NeuroCore-Secret`. Operates independently of `GROQ_API_KEY` and `GEMINI_API_KEY`.

---

## Environment Configuration

1. Copy `.env.example` to `.env` in the repository root and configure server-side credentials:

```dotenv
NEUROCORE_BASE_URL=http://127.0.0.1:8001
NEUROCORE_INTERNAL_SECRET=<generate-one-random-shared-secret>
NEUROCORE_TIMEOUT_MS=5000
```

2. Use the **same** `NEUROCORE_INTERNAL_SECRET` value when launching NeuroCore (never prefix internal secrets with `VITE_` or `NEXT_PUBLIC_`).

---

## Separate Local Startup Instructions

Run each component in its own terminal window:

### 1. Start NeuroCore Python Engine (`127.0.0.1:8001`)

```powershell
cd neurocore
$env:NEUROCORE_INTERNAL_SECRET = "<your-shared-secret>"
.\.venv\Scripts\uvicorn.exe app.main:app --host 127.0.0.1 --port 8001 --reload
```

See [neurocore/README.md](neurocore/README.md) for initial virtual environment setup.

### 2. Start Express API Backend (`localhost:3001`)

```powershell
$env:NEUROCORE_INTERNAL_SECRET = "<your-shared-secret>"
npm run dev:server
```

### 3. Start React Vite Frontend (`localhost:5173`)

```powershell
npm run dev:client
```

*(Alternatively, `npm run dev` starts Express API + Vite Frontend together.)*

---

## Verify Express → NeuroCore Health Check

Check Express connectivity and NeuroCore status cleanly without exposing any secret:

```powershell
Invoke-RestMethod -Uri "http://localhost:3001/api/health" -Method Get
```

`neurocore.status` clearly distinguishes:
- `"connected"` — NeuroCore reachable and internal secret verified (`200 OK` from `/internal/v1/status`).
- `"unavailable"` — Configured, but NeuroCore is offline, timed out, returned HTTP error, or rejected auth.
- `"not_configured"` — `NEUROCORE_INTERNAL_SECRET` or valid `NEUROCORE_BASE_URL` is missing on Express.

---

## Running Tests & Production Build

```powershell
# TypeScript + Vite build
npm run build

# Express backend + React test suites
npm test

# Python NeuroCore test suite
cd neurocore
.\.venv\Scripts\python.exe -m pytest -v
```
