#!/usr/bin/env bash
# One command, no keys: installs what is missing, then runs the API (API_PORT, default 8340)
# and the Vite dev server (PORT, default 5340), which proxies /api to it.
#   ./dev.sh --setup   only install (used by `npm test` and .logicpacks/pack.yaml)
#   ./dev.sh --serve   build the frontend and serve everything from the API on $PORT (default 8080), like the Dockerfile
set -euo pipefail
cd "$(dirname "$0")"
if [ -f .env ]; then set -a; . ./.env; set +a; fi

PY="$(command -v python3.12 || command -v python3)"
[ -x backend/.venv/bin/python ] || "$PY" -m venv backend/.venv
backend/.venv/bin/python -c "import fastapi, uvicorn, pytest, httpx" 2>/dev/null \
  || backend/.venv/bin/python -m pip install -q --disable-pip-version-check -r backend/requirements-dev.txt
[ -d frontend/node_modules ] || npm --prefix frontend ci --no-audit --no-fund

case "${1:-}" in
  --setup) exit 0 ;;
  --serve)
    npm --prefix frontend run build
    cd backend && exec .venv/bin/python -m uvicorn main:app --host 127.0.0.1 --port "${PORT:-8080}" ;;
esac

export API_PORT="${API_PORT:-8340}" PORT="${PORT:-5340}"
(cd backend && exec .venv/bin/python -m uvicorn main:app --host 127.0.0.1 --port "$API_PORT" --reload) &
API_PID=$!
(cd frontend && exec node_modules/.bin/vite) &
WEB_PID=$!
trap 'kill $API_PID $WEB_PID 2>/dev/null || true' EXIT INT TERM
echo
echo "  Margin is starting:  http://127.0.0.1:$PORT   (API on http://127.0.0.1:$API_PORT/api/health)"
echo
wait $WEB_PID
