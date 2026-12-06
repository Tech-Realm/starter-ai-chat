# AGENTS.md

starter-ai-chat ("Margin"): a complete AI chat app. `frontend/` is Vite + React with plain CSS; `backend/` is FastAPI with
SQLite through the stdlib (run from inside `backend/`: `python -m uvicorn main:app`). The browser talks to `/api` with a bearer
session token. `POST /api/conversations/{id}/chat` answers with Server-Sent Events: `meta`, `title`, `delta`, then `done` or
`error`, with `: hb` heartbeat comments. Three engines share one contract (`frontend/src/engines/`, `backend/engines.py`): the
scripted demo assistant (a deterministic mock, the default), an on-device WebLLM model (runs in the browser, posts finished turns
to `/turns`) and an OpenAI-compatible proxy that is refused in demo mode. Model text is untrusted: render it only through
`frontend/src/markdown.js` (no raw HTML, no `dangerouslySetInnerHTML`). The backend keeps no state in memory; sessions, rate
limits and the demo reset clock are rows in SQLite. Keep `backend/requirements.txt` to fastapi and uvicorn.

<!-- logicpacks:start -->
## LogicPacks: how to run and change this repo
Run on mocks (no keys, no account): `./dev.sh`, then open http://127.0.0.1:5340. The default engine is the scripted demo assistant; nothing calls out to the network.
Or: `uvx logicpacks@latest add github.com/Tech-Realm/starter-ai-chat --clone`, then `./lp-mock.sh &` and `./lp-run.sh ./dev.sh`.
- Pack: `.logicpacks/pack.yaml`. Rules: `.logicpacks/rules.yaml`.
- Keys (names only): OPENAI_API_KEY (optional, only for the "your own key" engine; OPENAI_BASE_URL and OPENAI_MODEL are optional settings).
- Keys rule: never paste or print key values, never commit `.env`. Add a real key with `logicpacks key add NAME`.
- Maintainer review: `backend/main.py` and `backend/engines.py` (the event stream contract and the demo-mode guards), `frontend/src/markdown.js` (the sanitiser), `frontend/vite.config.js` (the CSP), `frontend/public/fonts/**`.
- Super Skill `make-it-look-great`: `.logicpacks/skills/make-it-look-great/SKILL.md` (read it before any UI change).
- Before you finish: `npm test` (the `tests` check in `.logicpacks/rules.yaml`).
<!-- logicpacks:end -->
