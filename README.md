# starter-ai-chat

[![Edit this app](https://logicpacks.io/badge/edit.svg)](https://logicpacks.io/Tech-Realm/starter-ai-chat/edit)

A complete AI chat app you can run, read and make your own: accounts, streaming replies, conversation history,
share links, usage limits and three model engines behind one interface. The public demo answers with a scripted
assistant, so it costs nothing to host. The sample product is called "Margin"; the name and all copy are placeholders.

Live demo: https://chat.demo.logicpacks.io/

![The chat thread on desktop](docs/screenshot.png)

Open as a pack: https://logicpacks.io/Tech-Realm/starter-ai-chat

## Run it (one command, no keys)

```bash
./dev.sh
```

Then open http://127.0.0.1:5340. Needs Node 20+ and Python 3.12. The script creates `backend/.venv`, installs both
halves, starts the API on port 8340 and the Vite dev server on 5340 (which proxies `/api`). Data goes to `./data/app.db`.

`./dev.sh --serve` builds the frontend and serves everything from the API on one port (8080), the way the Dockerfile does.

## What you get

- **Accounts**: sign up, log in, log out, password reset, delete account. Opaque session tokens (hashed in SQLite), scrypt passwords.
- **Conversations**: create, rename, delete, search (titles and message text), automatic title from the first message.
- **Streaming**: Server-Sent Events with heartbeats; Stop keeps the partial reply; Regenerate; edit and resend your last message.
- **Rendering**: a small markdown renderer written for this app (headings, lists, tables, quotes, code with highlighting and copy
  buttons). No raw HTML is ever rendered; links are limited to http(s) and mailto and open with `rel="noopener noreferrer nofollow"`.
- **Engines**, chosen per conversation (see below), and **instructions** (system prompts): four presets plus your own saved ones.
- **Attachments**: text, markdown and code files are inlined into the prompt (3 files, 20,000 characters each). Images are not supported.
- **Share links**: a read-only snapshot page you can update or revoke. Not indexed by search engines.
- **Usage limits**: a daily message cap per user with a visible meter, a per-message length cap, and a calm "limit reached" state.
- **Export** a conversation as markdown. **Keyboard shortcuts** (press Ctrl or Cmd + /). **Settings**: light/dark/system theme,
  default engine, default instructions. **Admin** page with totals and accounts.

## The three engines

| Engine | What answers | Where it runs | Notes |
|---|---|---|---|
| Demo assistant (scripted) | canned, deterministic text | the backend | A mock, labelled as one everywhere. Default. Streams token by token. |
| On-device model | Qwen2.5 0.5B Instruct through WebLLM | the visitor's browser (WebGPU) | Opt-in: one download of about 300 MB, then cached. Nothing is sent to a server. |
| Your own key (local only) | any OpenAI-compatible endpoint | your provider, through your backend | Base URL + key + model name. Off in demo mode. |

Engines share one contract: `frontend/src/engines/index.js` (registry and `run`), `frontend/src/engines/server.js` and
`frontend/src/engines/ondevice.js` in the browser; `backend/engines.py` on the server. Add a fourth by adding an entry in both.

**On-device model.** The WebLLM library (a 6 MB chunk) and the weights are fetched only after the person presses the download
button, which states the size. The CSP allows exactly the hosts they come from: `huggingface.co`, its `*.hf.co` download CDN and
`raw.githubusercontent.com` (the WebGPU model library). Browsers without WebGPU, phones and low-memory devices get a clear
"can't run this" state. Finished turns are posted to the backend, so history is the same for every engine. It was checked end to
end in Chromium 149 on Apple Metal; answers from a model this small are short and sometimes wrong. Build with the on-device
flag set to 0 (see `.env.example`) to leave the engine and its CSP hosts out entirely.

**Your own key.** Either put the endpoint and key in the server environment (names in `.env.example`; add the value with
`logicpacks key add` or a local `.env`), or type them in Settings: they stay in that browser's storage and ride along on each
request to your own backend, which uses them once and never stores them. Works with any OpenAI-compatible
`/chat/completions` endpoint, including a local one. On a server that strangers can sign up to, turn browser-entered keys off
(see `.env.example`), because the backend calls whatever base URL a signed-in user enters.

## Demo mode

Start the backend with demo mode on (see `.env.example`) and it is safe to leave public:

- a banner on every screen and on sign-up: "Demo: data resets every 24 hours. Do not enter real personal data.";
- all user data is wiped every 24 hours (checked lazily on start-up and on requests; `GET /api/demo` reports the next reset);
- no email is sent: the password reset link is shown on screen;
- per-address limits (5 sign-ups a day, 10 sign-in attempts per 10 minutes, 120 API calls a minute) and caps on accounts,
  conversations, messages, field lengths and request size, all answered with clean 429 / 413 JSON that the UI shows;
- share pages open only for their owner, so nothing a visitor types is shown to anyone else;
- the backend refuses to proxy any key, so the demo can never be used as an open relay;
- the admin page is read-only with masked emails.

## Test

```bash
npm test
```

Runs the backend tests (pytest walks sign up, chat streaming, rename, instructions, share, usage cap, export, log out and in,
delete account, plus demo wipe, rate limits and the key-proxy refusal), the markdown sanitiser unit test (XSS cases) and a
production build of the frontend. No network access; about 30 seconds.

## Deploy

- **LogicPacks**: `logicpacks deploy` puts `frontend/` on static hosting and `backend/` on the container platform. The frontend
  reads the API address from its build-time setting (see `.env.example`); set the allowed origins on the backend to the frontend's address.
- **One container**: `docker build -t starter-ai-chat . && docker run -p 8080:8080 -v chat-data:/data starter-ai-chat`.
  The API serves the built frontend from the same port.
- The backend keeps everything in SQLite under its data directory and holds no state in memory, so it survives being put to
  sleep and restarted. Security headers are sent by the API; the frontend build writes its Content-Security-Policy into
  `index.html` and `dist/_headers`.

## Make it yours

1. Rename the product: search for "Margin" in `frontend/` (title, brand, a few sentences).
2. Change the look: tokens are at the top of `frontend/src/styles.css`. Read `.logicpacks/skills/make-it-look-great/SKILL.md` first.
3. Replace the scripted replies in `backend/engines.py` (`mock_reply`), or make another engine the default in Settings.
4. Wire up email for password resets: one marked spot in `backend/main.py` (`reset_request`).
5. Tune limits and behaviour with the settings in `.env.example`.

## What is mocked

- The **demo assistant** is a script, not a model. It says so in the picker, on every reply and under the composer.
- **Email** is not sent. In demo mode the reset link is shown on screen; otherwise it is printed to the server log until you add a provider.
- There is no billing and no image understanding.

## What is inside

```
frontend/                 Vite + React, plain CSS
  src/App.jsx             session, routes (hash based, works from any sub-path), demo banner
  src/api.js              fetch client, session token, SSE reader
  src/markdown.js         the safe markdown renderer; src/highlight.js the code tokenizer
  src/engines/            engine registry, server engines, on-device engine
  src/components/         ChatApp (sidebar, thread, title bar), Composer, EnginePicker, Dialogs, Auth, SharePage, Admin
  src/styles.css          tokens and every style
  test/markdown.test.js   sanitiser unit test
  vite.config.js          dev proxy and the build-time CSP plugin
backend/                  FastAPI + SQLite (stdlib sqlite3)
  main.py                 routes, SSE streaming, demo guard, share links, admin
  store.py                settings, schema, sessions, rate limits, the 24 h demo wipe
  engines.py              scripted demo assistant, OpenAI-compatible proxy, stream runner with heartbeats
  tests/                  pytest: the whole flow, demo mode, the key proxy
.logicpacks/              repo pack: pack.yaml, rules.yaml, the make-it-look-great Super Skill
```

## Start from this template

```bash
uvx logicpacks@latest remix github.com/Tech-Realm/starter-ai-chat
```

Credit line for your copy:

```markdown
Remixed from [Tech-Realm/starter-ai-chat](https://github.com/Tech-Realm/starter-ai-chat) ([original on LogicPacks](https://logicpacks.io/Tech-Realm/starter-ai-chat)).
```

## License

MIT. Fonts (Newsreader, Instrument Sans, JetBrains Mono) are under the SIL Open Font License 1.1, see `frontend/public/fonts/LICENSE.txt`.
