"""Model engines the backend can stream from.

  mock   "Demo assistant (scripted)": deterministic canned replies, always on.
  byok   "Your own key": any OpenAI-compatible /chat/completions endpoint. Off in demo mode.
  ondevice runs in the visitor's browser (WebLLM); the backend only stores its finished turns.

Each server engine is an async generator of text chunks. `stream_engine` runs it in a
task that feeds a queue, so the route can interleave heartbeats and stop it on disconnect.
"""
from __future__ import annotations

import asyncio
import ipaddress
import json
import re
import threading
import urllib.error
import urllib.request
from urllib.parse import urlparse

from store import settings

ENGINE_IDS = ("mock", "ondevice", "byok")


class EngineError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code, self.message = code, message


# ---------------------------------------------------------------- 1. scripted mock

MOCK_TOUR = """## What this window can render

I am the **demo assistant**: a scripted mock that lives in the backend and streams canned text token by token. No model is running, which is why the public demo costs nothing.

Here is the formatting the thread understands:

- **Bold**, *italic*, ~~struck~~ and `inline code`
- Links such as [the README](https://example.com/readme), opened safely in a new tab
- Nested lists
  - like this one
  - and this

> Quotes sit behind a rule in the margin.

| Engine | Runs where | Needs a key |
|---|---|---|
| Demo assistant | this server | no |
| On-device model | your browser | no |
| Your own key | your server | yes |

```python
def stream(text):
    for token in text.split():
        yield token  # one SSE event each
```

1. Ask me for *code*, a *table* or *how the app works*.
2. Or switch engines from the picker above the composer.
"""

MOCK_HOW = """## How this app works

You are looking at a small, complete chat product. The reply you are reading is **scripted**, but everything around it is real.

1. **Frontend**: React, built with Vite, plain CSS. It renders markdown with its own small renderer, so no raw HTML ever reaches the page.
2. **Backend**: FastAPI with SQLite. Accounts, conversations, share links and usage limits all live there.
3. **Streaming**: the browser sends one `POST` and reads a Server-Sent Events stream back.

```text
event: meta    -> ids for the new messages
event: delta   -> {"t": "one token"}
event: title   -> the auto-generated title
event: done    -> the saved reply and your usage
```

Three engines plug into the same thread:

| Engine | What answers | Cost to host |
|---|---|---|
| Demo assistant (scripted) | canned text from `backend/engines.py` | nothing |
| On-device model | a small model in *your* browser over WebGPU | nothing |
| Your own key | any OpenAI-compatible endpoint | yours |

Press **Stop** while I am typing and the partial reply is kept. **Regenerate** asks again, and you can edit your last message and resend it.
"""

MOCK_CODE = """Here is a small, dependency-free debounce. It waits until calls stop for `wait` milliseconds, then runs once with the latest arguments.

```javascript
export function debounce(fn, wait = 200) {
  let timer = null;
  function debounced(...args) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn.apply(this, args);
    }, wait);
  }
  debounced.cancel = () => clearTimeout(timer);
  return debounced;
}

// usage: search as the user types, at most once per pause
const search = debounce((q) => console.log("searching for", q), 250);
```

Two things worth knowing:

- Call `search.cancel()` when the component goes away, or a late timer will fire into nothing.
- For scroll or resize handlers you usually want *throttle* instead: it runs at a steady rate rather than waiting for silence.

This answer is scripted. Use the copy button on the block to check that it works.
"""

MOCK_COMPARE = """## The three engines, side by side

| | Demo assistant | On-device model | Your own key |
|---|---|---|---|
| Answers come from | a script | a small open model | the model you choose |
| Runs on | this server | your device (WebGPU) | your provider |
| First use | instant | one download, then cached | instant |
| Quality | fixed text | modest, fine for short chat | as good as the model |
| Private | nothing leaves the app | nothing leaves the browser | goes to your provider |
| In the public demo | **on** | opt-in | **off** |

**Which one should you ship?** Keep the demo assistant for tests and screenshots, since it is deterministic. Offer the on-device model when you want real answers with no bill. Wire up your own key when you run the app yourself.

*This comparison is scripted text from the demo assistant.*
"""

MOCK_SQL = """Here is a query that finds each user's most recent conversation:

```sql
SELECT u.email, c.title, c.updated_at
FROM users AS u
JOIN conversations AS c ON c.user_id = u.id
WHERE c.updated_at = (
  SELECT MAX(updated_at) FROM conversations WHERE user_id = u.id
)
ORDER BY c.updated_at DESC
LIMIT 20;
```

The correlated subquery keeps it readable on SQLite. *Scripted reply from the demo assistant.*
"""

_RULES: list[tuple[re.Pattern, str]] = [
    (re.compile(r"\b(render|markdown|formatting|show me what)\b", re.I), MOCK_TOUR),
    (re.compile(r"\b(how does this (app|work)|how (this|the) app works|architecture|explain (this|the) app|about this app)\b", re.I), MOCK_HOW),
    (re.compile(r"\b(compare|difference|versus|vs\.?)\b.*\bengines?\b|\bengines?\b.*\b(compare|table)\b", re.I), MOCK_COMPARE),
    (re.compile(r"\bsql\b|\bquery\b", re.I), MOCK_SQL),
    (re.compile(r"\b(debounce|code|function|javascript|snippet)\b", re.I), MOCK_CODE),
]


def mock_reply(history: list[dict], system_prompt: str = "") -> str:
    """Pure and deterministic: the same conversation always gets the same reply."""
    last = next((m for m in reversed(history) if m["role"] == "user"), None)
    text = (last or {}).get("content", "").strip()
    attachments = (last or {}).get("attachments") or []
    body = next((reply for pattern, reply in _RULES if pattern.search(text)), None)
    if body is None:
        quoted = " ".join(text.split())
        if len(quoted) > 140:
            quoted = quoted[:137].rstrip() + "..."
        turn = sum(1 for m in history if m["role"] == "user")
        body = (
            f"You said: *{quoted or '(nothing)'}*\n\n"
            "I am the **demo assistant**, a scripted mock, so I cannot really answer that. "
            f"This is turn {turn} of the conversation and every part of the app around me is real: "
            "streaming, history, search, share links and limits.\n\n"
            "Try one of these and I will show more:\n\n"
            "- *Show me what you can render*\n"
            "- *How does this app work?*\n"
            "- *Write a debounce function*\n"
            "- *Compare the three engines*\n\n"
            "For real answers, pick **On-device model** in the engine picker, or run the app yourself with your own key."
        )
    notes = []
    if attachments:
        names = ", ".join(f"`{a['name']}` ({len(a['text'])} characters)" for a in attachments)
        notes.append(f"Attached and inlined into the prompt: {names}.")
    if system_prompt.strip():
        first = " ".join(system_prompt.split())
        if len(first) > 80:
            first = first[:77].rstrip() + "..."
        notes.append(f"Instructions in effect: \"{first}\" (a real model would follow them; the script only reports them).")
    if notes:
        body = body.rstrip() + "\n\n---\n\n" + "\n\n".join(notes) + "\n"
    return body


def tokenize(text: str) -> list[str]:
    """Word-sized chunks that rejoin to exactly the input."""
    return re.findall(r"\s*\S+\s*", text) or ([text] if text else [])


async def mock_stream(history: list[dict], system_prompt: str):
    delay = settings.mock_delay_ms / 1000
    for token in tokenize(mock_reply(history, system_prompt)):
        if delay:
            await asyncio.sleep(delay)
        yield token


# ---------------------------------------------------------------- 3. your own key

def build_messages(history: list[dict], system_prompt: str) -> list[dict]:
    """OpenAI-style message list; text attachments are inlined into the user turn."""
    out = []
    if system_prompt.strip():
        out.append({"role": "system", "content": system_prompt.strip()})
    for m in history:
        content = m["content"]
        for a in m.get("attachments") or []:
            content += f"\n\n[Attached file: {a['name']}]\n```\n{a['text']}\n```"
        out.append({"role": m["role"], "content": content})
    return out


def resolve_key(browser_key: dict | None) -> dict:
    """Pick the endpoint for this request. The browser-supplied key is used for this call only and never stored."""
    if settings.demo:
        raise EngineError("byok_off_in_demo", "Bring-your-own-key works when you run it yourself. The public demo never proxies keys.")
    key = browser_key or {}
    api_key = str(key.get("api_key") or "").strip()
    if api_key and settings.browser_keys:
        base = str(key.get("base_url") or "").strip().rstrip("/") or "https://api.openai.com/v1"
        model = str(key.get("model") or "").strip() or settings.openai_model
    elif settings.openai_key:
        api_key, base, model = settings.openai_key, settings.openai_base, settings.openai_model
    else:
        raise EngineError("byok_no_key", "No key is set. Add one in Settings, or set it in the server environment.")
    parsed = urlparse(base)
    if parsed.scheme not in ("http", "https") or not parsed.hostname or len(base) > 300:
        raise EngineError("byok_bad_url", "The base URL must be an http(s) address.")
    try:
        if ipaddress.ip_address(parsed.hostname).is_link_local:
            raise EngineError("byok_bad_url", "That address is not allowed.")
    except ValueError:
        pass
    return {"api_key": api_key, "base_url": base, "model": model[:120]}


async def byok_stream(history: list[dict], system_prompt: str, key: dict):
    loop = asyncio.get_running_loop()
    queue: asyncio.Queue = asyncio.Queue()
    stop = threading.Event()
    payload = json.dumps({"model": key["model"], "messages": build_messages(history, system_prompt), "stream": True}).encode()
    request = urllib.request.Request(
        key["base_url"] + "/chat/completions",
        data=payload,
        headers={"Authorization": f"Bearer {key['api_key']}", "Content-Type": "application/json", "Accept": "text/event-stream"},
    )

    def put(item) -> None:
        loop.call_soon_threadsafe(queue.put_nowait, item)

    def worker() -> None:
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                for raw in response:
                    if stop.is_set():
                        return
                    line = raw.decode("utf-8", "replace").strip()
                    if not line.startswith("data:"):
                        continue
                    data = line[5:].strip()
                    if data == "[DONE]":
                        break
                    try:
                        delta = json.loads(data)["choices"][0].get("delta", {}).get("content")
                    except (ValueError, KeyError, IndexError, AttributeError):
                        continue
                    if delta:
                        put(delta)
            put(None)
        except urllib.error.HTTPError as err:
            detail = ""
            try:
                detail = json.loads(err.read(2000)).get("error", {}).get("message", "")
            except Exception:
                pass
            put(EngineError("upstream_error", f"The model endpoint answered {err.code}. {detail}".strip()[:300]))
        except Exception as err:  # connection refused, timeout, bad TLS ...
            put(EngineError("upstream_unreachable", f"Could not reach the model endpoint ({type(err).__name__})."))

    threading.Thread(target=worker, daemon=True).start()
    try:
        while True:
            item = await queue.get()
            if item is None:
                return
            if isinstance(item, EngineError):
                raise item
            yield item
    finally:
        stop.set()


# ---------------------------------------------------------------- shared runner

async def stream_engine(engine: str, history: list[dict], system_prompt: str, key: dict | None):
    """Yield ("delta", text) and ("heartbeat", None) until the engine finishes. Raises EngineError."""
    source = mock_stream(history, system_prompt) if engine == "mock" else byok_stream(history, system_prompt, key or {})
    queue: asyncio.Queue = asyncio.Queue()

    async def pump() -> None:
        try:
            async for chunk in source:
                await queue.put(("delta", chunk))
            await queue.put(("end", None))
        except EngineError as err:
            await queue.put(("error", err))
        except Exception:
            await queue.put(("error", EngineError("engine_failed", "The engine stopped unexpectedly.")))

    task = asyncio.create_task(pump())
    try:
        while True:
            try:
                kind, value = await asyncio.wait_for(queue.get(), timeout=settings.heartbeat_s)
            except asyncio.TimeoutError:
                yield "heartbeat", None
                continue
            if kind == "end":
                return
            if kind == "error":
                raise value
            yield kind, value
    finally:
        task.cancel()  # also unwinds the engine generator, which closes any upstream connection
