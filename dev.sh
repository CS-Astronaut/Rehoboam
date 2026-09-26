#!/usr/bin/env bash
# Runs the FastAPI backend (port 8321) and the Vite dev server together.
set -euo pipefail
cd "$(dirname "$0")"

cleanup() {
  kill "${API_PID:-}" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

.venv/bin/uvicorn main:app --port 8321 --app-dir server &
API_PID=$!

npm --prefix web run dev
