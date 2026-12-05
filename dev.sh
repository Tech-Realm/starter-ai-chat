#!/usr/bin/env sh
# One command: starts the chat on http://127.0.0.1:${PORT:-3000}. No install step, no dependencies.
# No OPENAI_API_KEY -> built-in mock. Put real values in .env (gitignored) or your shell to go live.
set -e
cd "$(dirname "$0")"
if [ -f .env ]; then set -a; . ./.env; set +a; fi
exec node server.js
