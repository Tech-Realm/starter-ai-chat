# AGENTS.md

starter-ai-chat: a zero-dependency Node chat server (`server.js`, node:http) and a vanilla frontend in `public/`.
`POST /api/chat` streams Server-Sent Events (`meta`, `delta`, `error`, `done`). With no `OPENAI_API_KEY` a built-in mock
answers; with a key, `OPENAI_BASE_URL` (default OpenAI) is called with `stream: true`. Chats persist in `data/chats.json`
(gitignored), seeded from `.logicpacks/demo/openai.json`. Do not add dependencies; render model text with text nodes only.

<!-- logicpacks:start -->
## LogicPacks: how to run and change this repo
Run on mocks (no keys, no account): `npm run dev` (or `./dev.sh`), then open http://127.0.0.1:3000. With no `OPENAI_API_KEY` the built-in mock streams replies; `POST /api/reset` restores the demo chats.
Or: `uvx logicpacks@latest add github.com/Tech-Realm/starter-ai-chat --clone`, then `./lp-mock.sh &` and `./lp-run.sh node server.js` (the badge then says "LogicPacks mock").
- Pack: `.logicpacks/pack.yaml`. Rules: `.logicpacks/rules.yaml`.
- Keys (names only): OPENAI_API_KEY (optional; OPENAI_BASE_URL and OPENAI_MODEL are optional settings).
- Keys rule: never paste or print key values, never commit `.env`. Add a real key with `logicpacks key add NAME`.
- Maintainer review: `server.js` (the event stream contract the UI depends on), `public/fonts/**`.
- Super Skill `make-it-look-great`: `.logicpacks/skills/make-it-look-great/SKILL.md` (read it before any UI change).
- Before you finish: `node test/smoke.mjs` (the `smoke` check in `.logicpacks/rules.yaml`).
<!-- logicpacks:end -->
