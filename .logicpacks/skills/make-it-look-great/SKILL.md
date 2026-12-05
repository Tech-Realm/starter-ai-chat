---
name: make-it-look-great
description: Design rules for restyling or extending the starter-ai-chat UI (thread, streaming caret, composer, empty state, sidebar, mode badge) in the NovaMotion visual language - dark tokens, Fraunces headlines, Geist UI, calm motion, 390 px first, fast. Use before any UI change in public/.
---
# Make it look great (starter-ai-chat)

Use this when you restyle, extend or add a screen to this app. Follow the rules below exactly; they keep every screen in one
visual language (dark, calm, one warm accent, serif headlines) and keep the page fast on a phone.

## Where the look lives

- Tokens, fonts, buttons, badges, the `.rise` entrance: `public/nova.css` (`:root`, `--bg` at line 26). Change values there, never inline.
- App layout (sidebar, thread, composer, mobile drawer): `public/style.css`. Message styles: `public/style.css:56` (`.msg`).
- Markup: `public/index.html`. Behaviour: `public/app.js`.
  - Safe renderer for model text (paragraphs, inline code, fenced code, the streaming caret): `public/app.js:33` (`renderMarkdown`).
  - Sending and reading the event stream: `public/app.js:116` (`send`). Composer (autosize, Enter to send): `public/app.js:179` (`autosize`).
- Dot field behind the empty state only: `public/dotfield.js:11` (`mountDotField`), mounted and unmounted by `showEmpty` in `app.js`.
- Server stream contract (do not change the event names): `server.js:142` (`handleChat`) sends `meta`, `delta`, `error`, `done`.

Run it first and look at it: `npm run dev` (no keys needed), then open http://127.0.0.1:3000. Check 1440 px wide and 390 px wide.
The demo chats come from `.logicpacks/demo/openai.json`; `POST /api/reset` (or "Reset demo" in the sidebar) restores them.

## Colour (use the tokens, never new hex values)

| token | value | use |
|---|---|---|
| `--bg` | `#121212` | page background |
| `--panel` | `#1b1b1b` | cards, panels, user turns |
| `--line` | `#2c2c2c` | 1 px borders and dividers |
| `--ink` | `#ececea` | body text and headlines |
| `--muted` | `#a3a3a1` | secondary text, labels |
| `--accent` | `#efb548` | ONE warm accent: the send button, the streaming caret, focus rings |

- One accent per view. If two things are amber, one of them is wrong (the send button and the caret are never both prominent: the send button turns into the neutral stop button while streaming).
- No gradients on text, no glows, no drop shadows heavier than a 1 px line. Depth comes from `--panel` on `--bg`.
- Status colours are allowed only inside small badges (mock = amber, live = green).

## Type

- Headlines: **Fraunces** (`var(--display)`), weight 400-600, letter-spacing -0.02em, line-height 1.05. The empty-state h1 is `clamp(2.6rem, 7vw, 4.4rem)`; the chat title in the top bar is Fraunces 20 px.
- UI and body: **Geist** (`var(--sans)`), 16 px in the thread with line-height 1.65. Labels ("You", "Assistant"), the model name, hints and code: **Geist Mono** (`var(--mono)`), 11-13.5 px; role labels uppercase with 0.12em tracking.
- Fonts are self-hosted woff2 from the OFL `@fontsource-variable` packages in `public/fonts/`, with `font-display: swap`. Never add a Google Fonts link or a second font family.
- Thread column max 760 px so lines stay readable.

## Composition: one asset carries the page, the UI is the hero

- Each view has ONE thing that carries it: the conversation itself. On the empty state it is the big "Ask anything." headline over the quiet dot field; in a chat it is the thread. Everything else is quiet text on dark.
- No avatars, no stock photos, no illustration packs, no icon soup. Three icons only: menu, send, stop.
- Generous space: 22 px between turns, 28 px above the first one.

## Motion explains, it does not decorate

- Entrances: elements rise 14 px and fade in once, `0.8s cubic-bezier(0.22, 1, 0.36, 1)`, staggered 80 ms (`.rise .d1 .d2 ...`). New messages rise in 0.5 s with the same easing. Nothing loops except the hero field and the streaming caret (which exists only while text is arriving).
- Background field: canvas 2D dot matrix with slow wave lines, capped at 30 fps, devicePixelRatio capped at 1.5, paused when off-screen (IntersectionObserver) and in hidden tabs (visibilitychange), one still frame under `prefers-reduced-motion`. Quieter dots behind the headline so it always reads. Only on the empty state; it is stopped as soon as a chat is open. No video backgrounds, no Lottie, no WebGL for decoration.
- Hover: border colour or 1 px lift only, 200 ms with the same easing.
- Every animation must respect `prefers-reduced-motion: reduce` (the caret stops blinking, messages do not rise).

## Mobile first (390 px)

- Design at 390 px first, then widen. No horizontal scroll at 390 px (`document.documentElement.scrollWidth <= 390`); long code scrolls inside its own `pre`.
- Tap targets at least 44 px tall. The composer textarea is 16 px so iOS does not zoom.
- Below 760 px the sidebar becomes a drawer (menu button, scrim, closes on pick); the composer stays pinned at the bottom above the safe area; only three suggested prompts show.

## Speed (LCP under 1.5 s on mobile)

- The LCP element is the headline text, not an image. Preload the Fraunces woff2 used by the h1 (already in `index.html`).
- No render-blocking third-party scripts, no analytics in the template, no web fonts from CDNs, no markdown or highlight libraries.
- Images: WebP or AVIF, explicit width and height, `loading="lazy"` below the fold.
- Keep JS for the first view small (today about 11 KB unminified across `app.js` and `dotfield.js`, no framework).

## This template

- **Thread, not bubbles.** User turns sit in a `--panel` box with a 1 px `--line` border; assistant replies are open text on `--bg`, full column width. Do not add left/right chat bubbles, tails or avatars.
- **Streaming caret.** While a reply streams, an amber block caret (`.caret`) sits at the end of the last paragraph and blinks with `steps(2)`. It goes away when the stream ends or is stopped. Keep auto-scroll only when the reader is already near the bottom.
- **Code blocks.** Fenced code renders as `pre > code` in Geist Mono 13.5 px on `#0e0e0e` with a 1 px line and 12 px radius; inline code gets a small panel chip. No syntax colouring by default; if you add it, use muted tints plus at most the accent.
- **Render safely.** Model text is untrusted: build DOM with `textContent` / text nodes like `renderMarkdown` does. Never set `innerHTML` from a reply.
- **Composer.** One rounded panel (18 px radius) holding an auto-growing textarea (max 200 px) and one 44 px round button: amber send, or neutral stop while streaming. Enter sends, Shift+Enter is a new line, IME composition never sends.
- **Empty state.** Mono eyebrow, Fraunces h1, one muted sentence, then 2x2 suggested prompts (1 column on mobile) as quiet panel buttons. The dot field sits behind it with its calm centre on the copy.
- **Sidebar.** Brand dot + "Chat" in Fraunces, "+ New chat", the list (current chat = panel + line), and at the bottom the mode badge and "Reset demo".
- **Mode badge.** Always visible: "mock mode" (amber, built-in mock, no key), "LogicPacks mock" (amber, a key marked `lpmock`), "live" (green). It reads `/api/config`; never print the key or any part of it.

## Checklist before you finish

- [ ] Only the six colour tokens are used; one amber accent per view.
- [ ] Headlines in Fraunces, UI in Geist, numbers and labels in Geist Mono; no new font files or font links.
- [ ] Entrance rises use `cubic-bezier(0.22, 1, 0.36, 1)` and run once; nothing else loops.
- [ ] `prefers-reduced-motion: reduce` shows a still page.
- [ ] 390 px wide: no horizontal scroll, tap targets >= 44 px, primary action above the fold.
- [ ] Lighthouse mobile: LCP < 1.5 s, CLS < 0.05.
- [ ] Replies still stream token by token with the caret; Stop ends the stream and keeps the partial text.
- [ ] A reply with a fenced code block renders in Geist Mono and scrolls sideways inside the block at 390 px.
- [ ] The drawer opens and closes at 390 px; picking a chat closes it.
- [ ] The mode badge is visible and correct with no key (mock mode).
- [ ] No `innerHTML` with model text; no new dependencies.
- [ ] No key values anywhere (code, docs, screenshots). Keys are names in `.env.example` only.

## Verify

```bash
node test/smoke.mjs                       # no key: streams a mock reply, persists across a restart, reset works
npm run dev &                             # then open http://127.0.0.1:3000 at 1440 and 390 px
curl -s http://127.0.0.1:3000/api/health  # {"ok":true,"mode":"mock"}
```
