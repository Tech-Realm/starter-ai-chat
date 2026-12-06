---
name: make-it-look-great
description: Design rules for restyling or extending the starter-ai-chat UI ("Margin") - paper-and-ink tokens with one green accent, Newsreader replies hanging off a margin rule, Instrument Sans controls, the composer, engine picker, drawer and dialogs, calm motion, 390 px first, strict CSP. Use before any UI change in frontend/src.
---
# Make it look great (starter-ai-chat)

Use this when you restyle, extend or add a screen to this app. The look is a reading room, not a chat toy: warm paper, dark ink,
one green, replies typeset like a page with a rule in the margin. Follow the rules below so every screen stays in that language
and the app stays fast and safe.

## Where the look lives

- Tokens (light and dark), fonts and every style: `frontend/src/styles.css` (`:root` tokens start at line 7; dark values right below).
- One turn in the thread (your note, the typeset reply, engine label, streaming caret): `frontend/src/components/Thread.jsx:27` (`MessageView`).
  Code blocks with the copy button: `frontend/src/components/Thread.jsx:6` (`CodeBlock`). Empty state and the four starters: `frontend/src/components/Thread.jsx:78` (`EmptyState`).
- Model text to elements: `frontend/src/markdown.js:205` (`renderMarkdown`); link filter `frontend/src/markdown.js:11` (`safeUrl`). Token colours come from `frontend/src/highlight.js`.
- Sidebar (brand, search, list, usage meter): `frontend/src/components/ChatApp.jsx:12` (`Sidebar`). Title bar and its menu: `frontend/src/components/ChatApp.jsx:85` (`TitleBar`).
- Composer (textarea, attach, engine pill, instructions, send/stop, limit card): `frontend/src/components/Composer.jsx`; sending is `submit` at line 29.
- Engine picker and the on-device download states: `frontend/src/components/EnginePicker.jsx:71` (`EnginePicker`), `frontend/src/components/EnginePicker.jsx:12` (`OnDevicePanel`).
- Dialogs (instructions, share, settings, shortcuts, confirm) share `Modal` in `frontend/src/components/ui.jsx`.
- The CSP is generated in `frontend/vite.config.js:8` (`buildCsp`). The stream the UI reads is produced by `backend/main.py:597` (`chat`); the scripted replies are in `backend/engines.py:159` (`mock_reply`).

Run it first and look at it: `./dev.sh` (no keys needed), then open http://127.0.0.1:5340. Sign up with any made-up email. Check 1440 px and 390 px, light and dark (Settings).

## Colour (use the tokens, never new hex values)

| token | light | dark | use |
|---|---|---|---|
| `--bg` | `#f4f1ea` | `#141917` | the page: warm paper / deep green-black |
| `--surface` | `#fbf9f4` | `#1b2220` | sidebar, inputs, cards, dialogs' inner panels |
| `--sunken` | `#ebe7dc` | `#0f1312` | your own turns, code blocks, hover fills |
| `--line` | `#d8d2c3` | `#2d3733` | 1 px borders and rules |
| `--ink` | `#1d2420` | `#e6ebe7` | text |
| `--muted` | `#59625c` | `#9ba7a0` | secondary text, labels (AA on `--bg`) |
| `--accent` | `#1f6b57` | `#7fd1b5` | the ONE accent: primary button, send, focus ring, active rule, links |
| `--accent-soft` | `#dcebe3` | `#1d332c` | focus halo, selected chips, avatar |
| `--warm` | `#8f4a17` | `#e2ab7c` | strings and numbers in code, "stopped", limit states |
| `--danger` | `#a3341f` | `#f09a85` | destructive actions and errors only |
| `--banner` | `#efe1b8` | `#3a331d` | the demo banner and caution notes |

- One accent. Green marks what you can act on or what is live (the streaming rule, the active conversation). If two unrelated things are green in one view, one is wrong.
- No gradients, no glass, no glow. Depth is paper on paper: `--surface` on `--bg`, a 1 px `--line`. The only shadow is `--shadow` on dialogs, menus and the phone drawer.
- Every new colour pair must pass AA (4.5:1) in both themes. Add tokens to both `:root` blocks or not at all.

## Type

- Replies and headlines: **Newsreader** (`var(--serif)`). Replies are 18 px / 1.62 (17.5 px on phones); headings inside a reply are weight 600 with -0.015em tracking. Page titles (empty state, dialogs, share page) are weight 400-500, `clamp(32px, 4.6vw, 50px)` at most, tracking -0.02em.
- Controls, labels, your own turns, tables: **Instrument Sans** (`var(--sans)`), 15.5 px base, 16 px in inputs (so iOS does not zoom). Small labels are 12 px, weight 600, uppercase, 0.08-0.12em tracking.
- Code: **JetBrains Mono** (`var(--mono)`), 13.5 px / 1.6, ligatures off.
- Three self-hosted woff2 files in `frontend/public/fonts/` (OFL, licence file beside them), `font-display: swap`, the two text faces preloaded in `frontend/index.html`. No font CDNs and no fourth family.
- Reply column is at most 780 px wide; keep lines near 70 characters.

## Composition

- **The thread is a page.** A reply is open, typeset text that hangs off a 2 px rule in the left margin, with a small uppercase engine label above it. No bubbles, no avatars and no background behind replies. Your own turns are the opposite: a compact sans note on `--sunken`, right-aligned, at most 86% wide, with one squared corner.
- **Say what answered.** Every reply carries the engine name and its tag ("scripted", "in your browser", "local only"). The demo assistant is a mock and must be labelled as one wherever it appears: the picker, each reply, the composer pill and the line under the composer. Never remove those labels.
- **One composer.** A single rounded panel (16 px radius): textarea on top; below it attach, the engine pill, instructions, then one 44 px square button on the right that is green "send" or ink "stop". Hints (editing, model not loaded, file problems) sit above the panel, never inside the thread.
- **Lists are rules, not cards.** The starter prompts and the conversation list are rows divided by 1 px lines with a 2 px accent edge on hover or when active. Use bordered cards only where a choice has its own state (the engine picker).
- **Empty and blocked states speak plainly.** One serif sentence, one muted line, one action. See the limit card, the "can't run this" state in the engine picker and the share page errors for the tone.
- Icons are 1.7 px line icons from `Icon` in `frontend/src/components/ui.jsx`. Add a path there; do not add an icon library or emoji.

## Motion

- Easing `var(--ease)` (`cubic-bezier(0.2, 0.8, 0.2, 1)`); 0.18 s for hover and focus, 0.25-0.35 s for things that enter (a streaming reply, a dialog, the drawer).
- Nothing loops except the streaming caret (a green block that blinks in two steps) and the boot mark. The margin rule turns green only while a reply is being written.
- Do not animate a finished reply when it replaces the streaming one: the swap must be invisible.
- `prefers-reduced-motion: reduce` turns every animation and transition off (one rule at the end of `styles.css`); keep new motion inside that rule's reach.

## Mobile first (390 px)

- Below 860 px the sidebar becomes a drawer (86vw, at most 330 px) with a scrim; picking a conversation closes it. The title bar keeps menu, title, share and more.
- The composer stays pinned at the bottom: the app is a `100dvh` column, the viewport meta uses `interactive-widget=resizes-content`, and paddings add `env(safe-area-inset-*)`. Do not make the page itself scroll; only `.scroll`, `.side-list` and dialogs scroll.
- Dialogs become bottom sheets (`.modal-sheet`). Tap targets are at least 44 px. No horizontal scroll: code and tables scroll inside their own box.

## Safety and speed

- Model output is untrusted. It reaches the page only through `renderMarkdown`, which builds React elements from a parsed tree: there is no raw-HTML node and links keep only http(s) and mailto. Never use `dangerouslySetInnerHTML` or `innerHTML`. If you add a markdown feature, add a hostile case to `frontend/test/markdown.test.js`.
- The CSP has no `'unsafe-inline'`: no inline scripts, no `style=""` strings in markup, no third-party hosts. The on-device engine's hosts are listed once in `vite.config.js`; do not widen them.
- First load is about 70 KB of JS (gzip) plus two fonts. The on-device library is a separate 6 MB chunk loaded only after the person opts in: keep every import of `@mlc-ai/web-llm` dynamic.

## Checklist before you finish

- [ ] Only tokens for colour; both themes checked; contrast AA.
- [ ] Replies in Newsreader on the margin rule, controls in Instrument Sans, code in JetBrains Mono; no new font files.
- [ ] Every reply and the composer still name the engine; the demo assistant still says it is scripted.
- [ ] 390 px: no horizontal scroll, drawer opens and closes, composer pinned, tap targets at least 44 px, dialogs are sheets.
- [ ] Keyboard: visible focus ring everywhere, Escape closes dialogs and stops a reply, Enter sends.
- [ ] `prefers-reduced-motion: reduce` shows a still page.
- [ ] No raw HTML from model text; the sanitiser test passes; the CSP is unchanged or stricter.
- [ ] No key values anywhere (code, docs, screenshots).

## Verify

```bash
npm test                                   # backend flow tests, markdown sanitiser test, frontend build
./dev.sh                                   # then open http://127.0.0.1:5340 at 1440 and 390 px, light and dark
curl -s http://127.0.0.1:8340/api/health   # {"ok":true}
```
