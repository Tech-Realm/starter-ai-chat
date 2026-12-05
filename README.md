# starter-ai-chat

[![Edit this app](https://logicpacks.io/badge/edit.svg)](https://logicpacks.io/Tech-Realm/starter-ai-chat/edit)

A small AI chat app that streams replies, with zero dependencies. It runs on a built-in mock until you add an OpenAI key.

![starter-ai-chat screenshot](docs/screenshot.png)

Open as a pack: https://logicpacks.io/Tech-Realm/starter-ai-chat

## Run it (one command, no keys)

```bash
npm run dev
```

Then open http://127.0.0.1:3000. Needs Node 18 or newer; there is nothing to install (`./dev.sh` does the same and also
reads a local `.env`). With no key the badge says **mock mode**: replies are canned but stream word by word like the real
thing, chats are saved to `data/chats.json` and survive a restart, and "Reset demo" (or `POST /api/reset`) restores the demo chats.

## Keys

| name | needed? | what it does |
|---|---|---|
| `OPENAI_API_KEY` | optional | empty = built-in mock; set = real replies |
| `OPENAI_BASE_URL` | optional | any OpenAI-compatible endpoint; empty = `https://api.openai.com/v1` |
| `OPENAI_MODEL` | optional | empty = `gpt-4o-mini` |

`OPENAI_BASE_URL` works with any OpenAI-compatible `/chat/completions` endpoint: LogicPacks' local mock (`./lp-mock.sh`
from `logicpacks add ... --clone` sets it for you), Groq (`https://api.groq.com/openai/v1`), or a local Ollama
(`http://127.0.0.1:11434/v1`, any non-empty key). A key marked `lpmock` shows the badge **LogicPacks mock**; a real key shows **live**.

To go live, add your own key to your local LogicPacks vault (the value never goes into the repo or a chat):

```bash
logicpacks key add OPENAI_API_KEY
```

or put it in a local `.env` (copy `.env.example`; `.env` is gitignored) and start with `./dev.sh`. Never paste key values into code, issues or an agent chat.

## Start from this template

```bash
uvx logicpacks@latest remix github.com/Tech-Realm/starter-ai-chat
```

`remix` is in logicpacks 1.0.22 and later. With an older logicpacks, do it by hand:

```bash
gh repo fork Tech-Realm/starter-ai-chat --clone=false
gh repo clone <you>/starter-ai-chat && cd starter-ai-chat
uvx logicpacks@latest add github.com/Tech-Realm/starter-ai-chat --clone   # pack + local mocks in your clone
# add the credit line below to README.md, commit, push
```

Credit line for your copy:

```markdown
[![Edit this app](https://logicpacks.io/badge/edit.svg)](https://logicpacks.io/<you>/starter-ai-chat/edit)

Remixed from [Tech-Realm/starter-ai-chat](https://github.com/Tech-Realm/starter-ai-chat) ([original on LogicPacks](https://logicpacks.io/Tech-Realm/starter-ai-chat)). Make your own flavour: https://logicpacks.io/<you>/starter-ai-chat/edit
```

## What is inside

```
server.js            node:http server: static files, /api/chat (SSE stream), chats API, built-in mock
public/index.html    the page: sidebar, thread, composer
public/app.js        streaming client, safe markdown-ish renderer, composer, drawer
public/style.css     app layout (tokens and shared pieces are in public/nova.css)
public/dotfield.js   the dot-field canvas behind the empty state
public/fonts/        Fraunces, Geist, Geist Mono (woff2, OFL)
test/smoke.mjs       no-key smoke test: stream, persistence across a restart, reset
.logicpacks/         repo pack: pack.yaml, rules.yaml, demo chats, the make-it-look-great Super Skill
```

API: `GET /api/health`, `GET /api/config`, `GET /api/chats`, `GET|DELETE /api/chats/:id`, `POST /api/reset`,
`POST /api/chat {chatId?, message}` -> `text/event-stream` with events `meta {chatId, mode}`, `delta {t}`, `error {error}`, `done {chatId}`.

## Make it look great

The repo carries a Super Skill for agents: `.logicpacks/skills/make-it-look-great/SKILL.md`. Ask your agent to restyle or extend
the app and point it there. It holds the design rules (colours, type, motion, mobile, speed) and a checklist.

## License

MIT. Fonts (Fraunces, Geist, Geist Mono) are under the SIL Open Font License 1.1, see `public/fonts/LICENSE.txt`.
