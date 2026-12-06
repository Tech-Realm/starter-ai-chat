"""starter-ai-chat backend: accounts, conversations, SSE chat streaming, share links, usage limits.

Run from inside backend/:  python -m uvicorn main:app --host 0.0.0.0 --port $PORT
"""
from __future__ import annotations

import asyncio
import json
import re
import secrets
import sqlite3
import time
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, PlainTextResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

import engines
import store
from engines import EngineError
from store import db, now, settings

DEMO_NOTICE = "Demo: data resets every 24 hours. Do not enter real personal data."
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
PRESETS = [
    {"id": "none", "name": "No instructions", "body": ""},
    {"id": "concise", "name": "Concise", "body": "Answer in as few words as the question allows. Lead with the answer, then at most three supporting points."},
    {"id": "teacher", "name": "Patient teacher", "body": "Explain step by step for a beginner. Define each new term once, use one small example, and end with a question that checks understanding."},
    {"id": "reviewer", "name": "Code reviewer", "body": "Review code like a careful senior engineer. Point out bugs first, then risks, then style. Show corrected code in fenced blocks."},
]


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, **extra) -> None:
        self.status, self.code, self.message, self.extra = status, code, message, extra


def error_response(status: int, code: str, message: str, **extra) -> JSONResponse:
    headers = {"Retry-After": str(extra["retry_after"])} if "retry_after" in extra else None
    return JSONResponse({"error": {"code": code, "message": message, **extra}}, status_code=status, headers=headers)


def client_ip(scope) -> str:
    if settings.trust_proxy:
        headers = {k.decode().lower(): v.decode() for k, v in scope.get("headers", [])}
        forwarded = headers.get("cf-connecting-ip") or headers.get("x-forwarded-for", "").split(",")[0]
        if forwarded.strip():
            return forwarded.strip()[:64]
    client = scope.get("client")
    return client[0] if client else "unknown"


class Guard:
    """Pure ASGI middleware (so streaming and disconnects pass straight through):
    security headers, the lazy demo wipe, body size cap and the demo per-IP API limit."""

    def __init__(self, app) -> None:
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        path = scope["path"]
        is_api = path.startswith("/api/")

        async def send_with_headers(message):
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", []))
                headers += [
                    (b"x-content-type-options", b"nosniff"),
                    (b"referrer-policy", b"strict-origin-when-cross-origin"),
                    (b"x-frame-options", b"DENY"),
                    (b"permissions-policy", b"camera=(), microphone=(), geolocation=()"),
                ]
                if is_api:
                    headers += [(b"cache-control", b"no-store"), (b"x-robots-tag", b"noindex, nofollow")]
                message = {**message, "headers": headers}
            await send(message)

        if is_api and scope["method"] != "OPTIONS" and path != "/api/health":
            store.demo_tick()
            length = next((v for k, v in scope.get("headers", []) if k == b"content-length"), b"0")
            if int(length or 0) > settings.max_body_bytes:
                return await error_response(413, "body_too_large", "That request is too large.")(scope, receive, send_with_headers)
            if settings.demo:
                wait = store.rate_hit(f"api:{client_ip(scope)}", 120, 60)
                if wait:
                    response = error_response(429, "rate_limited", "Too many requests. Wait a moment and try again.", retry_after=wait)
                    return await response(scope, receive, send_with_headers)
        await self.app(scope, receive, send_with_headers)


app = FastAPI(title="starter-ai-chat", docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(Guard)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
    max_age=600,
)
store.init_db()


@app.exception_handler(ApiError)
async def _api_error(_: Request, err: ApiError):
    return error_response(err.status, err.code, err.message, **err.extra)


@app.exception_handler(StarletteHTTPException)
async def _http_error(_: Request, err: StarletteHTTPException):
    code = {404: "not_found", 405: "method_not_allowed"}.get(err.status_code, "http_error")
    return error_response(err.status_code, code, str(err.detail))


@app.exception_handler(RequestValidationError)
async def _validation_error(_: Request, __: RequestValidationError):
    return error_response(422, "invalid_request", "The request was not understood.")


@app.exception_handler(Exception)
async def _crash(_: Request, __: Exception):
    return error_response(500, "server_error", "Something went wrong on the server.")


# ---------------------------------------------------------------- request helpers

async def read_json(request: Request) -> dict:
    body = b""
    async for chunk in request.stream():
        body += chunk
        if len(body) > settings.max_body_bytes:
            raise ApiError(413, "body_too_large", "That request is too large.")
    if not body:
        return {}
    try:
        data = json.loads(body)
    except ValueError:
        raise ApiError(400, "invalid_json", "The request body is not valid JSON.")
    if not isinstance(data, dict):
        raise ApiError(400, "invalid_json", "The request body must be a JSON object.")
    return data


def text_field(data: dict, name: str, max_len: int, *, required: bool = False, default: str = "") -> str:
    value = data.get(name, default)
    if value is None:
        value = default
    if not isinstance(value, str):
        raise ApiError(422, "invalid_field", f"'{name}' must be text.")
    value = value.strip()
    if required and not value:
        raise ApiError(422, "missing_field", f"'{name}' is required.")
    if len(value) > max_len:
        raise ApiError(413, "field_too_long", f"'{name}' can be at most {max_len} characters.", field=name, max=max_len)
    return value


def is_admin(conn, user) -> bool:
    if settings.demo:
        return False
    if settings.admin_email:
        return user["email"] == settings.admin_email
    first = conn.execute("SELECT MIN(id) AS id FROM users").fetchone()["id"]
    return first == user["id"]


def bearer(request: Request) -> str:
    header = request.headers.get("authorization", "")
    return header[7:].strip() if header.lower().startswith("bearer ") else ""


def current_user(request: Request):
    token = bearer(request)
    user = store.user_for_token(token) if token else None
    if not user:
        raise ApiError(401, "not_signed_in", "Please sign in.")
    return user


def limit(request: Request, bucket: str, count: int, window_s: int, message: str) -> None:
    wait = store.rate_hit(f"{bucket}:{client_ip(request.scope)}", count, window_s)
    if wait:
        raise ApiError(429, "rate_limited", message, retry_after=wait)


CONV_SELECT = "SELECT c.*, s.id AS share_id FROM conversations c LEFT JOIN shares s ON s.conversation_id = c.id"


def get_conversation(conn, user, conversation_id: str):
    row = conn.execute(CONV_SELECT + " WHERE c.id = ? AND c.user_id = ?", (conversation_id, user["id"])).fetchone()
    if not row:
        raise ApiError(404, "not_found", "That conversation does not exist.")
    return row


def get_messages(conn, conversation_id: str) -> list:
    return conn.execute("SELECT * FROM messages WHERE conversation_id = ? ORDER BY id", (conversation_id,)).fetchall()


def engine_field(data: dict, default: str) -> str:
    engine = data.get("engine", default)
    if engine not in engines.ENGINE_IDS:
        raise ApiError(422, "invalid_engine", "Unknown engine.")
    return engine


# ---------------------------------------------------------------- public info

@app.get("/api/health")
def health():
    return {"ok": True}


@app.get("/api/demo")
def demo_info():
    return {"demo": settings.demo, "next_reset_at": store.demo_tick(), "message": DEMO_NOTICE if settings.demo else ""}


@app.get("/api/config")
def config():
    byok_note = (
        "Bring-your-own-key works when you run it yourself." if settings.demo
        else "Uses the key from the server environment." if settings.openai_key
        else "Add a key in Settings; it stays in this browser."
    )
    return {
        "demo": settings.demo,
        "engines": [
            {"id": "mock", "available": True, "server_key": False, "note": ""},
            {"id": "ondevice", "available": True, "server_key": False, "note": ""},
            {"id": "byok", "available": not settings.demo, "server_key": bool(settings.openai_key) and not settings.demo,
             "browser_keys": settings.browser_keys and not settings.demo, "note": byok_note},
        ],
        "limits": {
            "daily_messages": settings.daily_cap,
            "message_chars": settings.max_message_chars,
            "attachments": settings.max_attachments,
            "attachment_chars": settings.max_attachment_chars,
        },
        "presets": PRESETS,
    }


# ---------------------------------------------------------------- accounts

def session_payload(conn, user, token: str | None = None) -> dict:
    out = {"user": store.user_public(user, is_admin(conn, user)), "usage": store.usage_for(conn, user["id"])}
    if token:
        out["token"] = token
    return out


@app.post("/api/auth/signup")
async def signup(request: Request):
    data = await read_json(request)
    email = text_field(data, "email", 254, required=True).lower()
    name = text_field(data, "name", 60)
    password = data.get("password") if isinstance(data.get("password"), str) else ""
    if not EMAIL_RE.match(email):
        raise ApiError(422, "invalid_email", "Enter a valid email address.")
    if not 8 <= len(password) <= 200:
        raise ApiError(422, "weak_password", "Use a password of at least 8 characters.")
    if settings.demo:
        limit(request, "signup", 5, 86400, "This network has created enough demo accounts for today.")
    salt, digest = store.hash_password(password)
    with db() as conn:
        if conn.execute("SELECT COUNT(*) AS n FROM users").fetchone()["n"] >= settings.max_users:
            raise ApiError(429, "signups_full", "Sign-ups are full right now. Try again after the next reset.")
        try:
            cur = conn.execute(
                "INSERT INTO users(email, name, pw_salt, pw_hash, created_at) VALUES(?, ?, ?, ?, ?)",
                (email, name or email.split("@")[0][:60], salt, digest, now()),
            )
        except sqlite3.IntegrityError:
            raise ApiError(409, "email_taken", "An account with that email already exists.")
        user = conn.execute("SELECT * FROM users WHERE id = ?", (cur.lastrowid,)).fetchone()
        return session_payload(conn, user, store.new_session(conn, user["id"]))


@app.post("/api/auth/login")
async def login(request: Request):
    data = await read_json(request)
    email = text_field(data, "email", 254, required=True).lower()
    password = data.get("password") if isinstance(data.get("password"), str) else ""
    limit(request, "login", 10, 600, "Too many sign-in attempts. Try again in a few minutes.")
    with db() as conn:
        user = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
        if not user or not store.verify_password(password[:200], user["pw_salt"], user["pw_hash"]):
            raise ApiError(401, "bad_credentials", "That email and password do not match.")
        return session_payload(conn, user, store.new_session(conn, user["id"]))


@app.post("/api/auth/logout")
def logout(request: Request):
    token = bearer(request)
    if token:
        with db() as conn:
            conn.execute("DELETE FROM sessions WHERE token_hash = ?", (store.token_hash(token),))
    return {"ok": True}


@app.post("/api/auth/reset/request")
async def reset_request(request: Request):
    data = await read_json(request)
    email = text_field(data, "email", 254, required=True).lower()
    limit(request, "reset", 5, 3600, "Too many reset requests. Try again later.")
    out: dict = {"ok": True, "message": "If that account exists, a reset link is on its way."}
    with db() as conn:
        user = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
        if user:
            token = secrets.token_urlsafe(32)
            conn.execute("DELETE FROM reset_tokens WHERE user_id = ?", (user["id"],))
            conn.execute("INSERT INTO reset_tokens(token_hash, user_id, expires_at) VALUES(?, ?, ?)", (store.token_hash(token), user["id"], now() + 3600))
            if settings.demo:
                # No outbound email in demo mode: hand the token back so the UI can show the link.
                out["reset_token"] = token
            else:
                # Mail is not wired up in this template. Send `token` with your provider here.
                print(f"[password reset] user {user['id']} asked for a reset; open #/reset/{token} in the app", flush=True)
    if settings.demo:
        out["demo_notice"] = "In demo mode the email is shown here instead of being sent."
    return out


@app.post("/api/auth/reset/confirm")
async def reset_confirm(request: Request):
    data = await read_json(request)
    token = text_field(data, "token", 200, required=True)
    password = data.get("password") if isinstance(data.get("password"), str) else ""
    if not 8 <= len(password) <= 200:
        raise ApiError(422, "weak_password", "Use a password of at least 8 characters.")
    with db() as conn:
        row = conn.execute("SELECT * FROM reset_tokens WHERE token_hash = ? AND expires_at > ?", (store.token_hash(token), now())).fetchone()
        if not row:
            raise ApiError(400, "bad_reset_token", "That reset link is invalid or has expired.")
        salt, digest = store.hash_password(password)
        conn.execute("UPDATE users SET pw_salt = ?, pw_hash = ? WHERE id = ?", (salt, digest, row["user_id"]))
        conn.execute("DELETE FROM reset_tokens WHERE user_id = ?", (row["user_id"],))
        conn.execute("DELETE FROM sessions WHERE user_id = ?", (row["user_id"],))
    return {"ok": True}


@app.get("/api/me")
def me(request: Request):
    user = current_user(request)
    with db() as conn:
        return session_payload(conn, user)


@app.patch("/api/me")
async def update_me(request: Request):
    user = current_user(request)
    data = await read_json(request)
    with db() as conn:
        if "name" in data:
            conn.execute("UPDATE users SET name = ? WHERE id = ?", (text_field(data, "name", 60, required=True), user["id"]))
        if isinstance(data.get("settings"), dict):
            incoming = data["settings"]
            prefs = json.loads(user["settings"] or "{}")
            if incoming.get("theme") in ("light", "dark", "system"):
                prefs["theme"] = incoming["theme"]
            if incoming.get("default_engine") in engines.ENGINE_IDS:
                prefs["default_engine"] = incoming["default_engine"]
            if "default_system_prompt" in incoming:
                prefs["default_system_prompt"] = text_field(incoming, "default_system_prompt", 2000)
            conn.execute("UPDATE users SET settings = ? WHERE id = ?", (json.dumps(prefs), user["id"]))
        user = conn.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()
        return session_payload(conn, user)


@app.delete("/api/me")
async def delete_me(request: Request):
    user = current_user(request)
    data = await read_json(request)
    password = data.get("password") if isinstance(data.get("password"), str) else ""
    if not store.verify_password(password[:200], user["pw_salt"], user["pw_hash"]):
        raise ApiError(403, "bad_credentials", "That password is not right, so nothing was deleted.")
    with db() as conn:
        conn.execute("DELETE FROM users WHERE id = ?", (user["id"],))
    return {"ok": True}


# ---------------------------------------------------------------- saved system prompts

@app.get("/api/prompts")
def list_prompts(request: Request):
    user = current_user(request)
    with db() as conn:
        rows = conn.execute("SELECT id, name, body FROM prompts WHERE user_id = ? ORDER BY id", (user["id"],)).fetchall()
    return {"presets": PRESETS, "prompts": [dict(r) for r in rows]}


@app.post("/api/prompts")
async def create_prompt(request: Request):
    user = current_user(request)
    data = await read_json(request)
    name = text_field(data, "name", 40, required=True)
    body = text_field(data, "body", 2000, required=True)
    with db() as conn:
        if conn.execute("SELECT COUNT(*) AS n FROM prompts WHERE user_id = ?", (user["id"],)).fetchone()["n"] >= settings.max_prompts:
            raise ApiError(429, "too_many_prompts", f"You can save up to {settings.max_prompts} prompts. Delete one first.")
        cur = conn.execute("INSERT INTO prompts(user_id, name, body, created_at) VALUES(?, ?, ?, ?)", (user["id"], name, body, now()))
        return {"prompt": {"id": cur.lastrowid, "name": name, "body": body}}


@app.delete("/api/prompts/{prompt_id}")
def delete_prompt(prompt_id: int, request: Request):
    user = current_user(request)
    with db() as conn:
        conn.execute("DELETE FROM prompts WHERE id = ? AND user_id = ?", (prompt_id, user["id"]))
    return {"ok": True}


# ---------------------------------------------------------------- conversations

@app.get("/api/conversations")
def list_conversations(request: Request, q: str = ""):
    user = current_user(request)
    q = q.strip()[:100]
    with db() as conn:
        if q:
            like = "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
            rows = conn.execute(
                CONV_SELECT + " WHERE c.user_id = ? AND (c.title LIKE ? ESCAPE '\\' OR EXISTS ("
                "SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.content LIKE ? ESCAPE '\\')) ORDER BY c.updated_at DESC, c.rowid DESC",
                (user["id"], like, like),
            ).fetchall()
        else:
            rows = conn.execute(CONV_SELECT + " WHERE c.user_id = ? ORDER BY c.updated_at DESC, c.rowid DESC", (user["id"],)).fetchall()
    return {"conversations": [store.conversation_public(r) for r in rows]}


@app.post("/api/conversations")
async def create_conversation(request: Request):
    user = current_user(request)
    data = await read_json(request)
    prefs = json.loads(user["settings"] or "{}")
    engine = engine_field(data, prefs.get("default_engine", "mock"))
    system_prompt = text_field(data, "system_prompt", 2000, default=prefs.get("default_system_prompt", ""))
    title = text_field(data, "title", 80)
    conversation_id = secrets.token_urlsafe(9)
    with db() as conn:
        if conn.execute("SELECT COUNT(*) AS n FROM conversations WHERE user_id = ?", (user["id"],)).fetchone()["n"] >= settings.max_conversations:
            raise ApiError(429, "too_many_conversations", f"You can keep up to {settings.max_conversations} conversations. Delete one to start another.")
        conn.execute(
            "INSERT INTO conversations(id, user_id, title, engine, system_prompt, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?)",
            (conversation_id, user["id"], title, engine, system_prompt, now(), now()),
        )
        return {"conversation": store.conversation_public(get_conversation(conn, user, conversation_id)), "messages": []}


@app.get("/api/conversations/{conversation_id}")
def read_conversation(conversation_id: str, request: Request):
    user = current_user(request)
    with db() as conn:
        row = get_conversation(conn, user, conversation_id)
        return {"conversation": store.conversation_public(row), "messages": [store.message_public(m) for m in get_messages(conn, conversation_id)]}


@app.patch("/api/conversations/{conversation_id}")
async def update_conversation(conversation_id: str, request: Request):
    user = current_user(request)
    data = await read_json(request)
    with db() as conn:
        get_conversation(conn, user, conversation_id)
        if "title" in data:
            conn.execute("UPDATE conversations SET title = ? WHERE id = ?", (text_field(data, "title", 80, required=True), conversation_id))
        if "engine" in data:
            conn.execute("UPDATE conversations SET engine = ? WHERE id = ?", (engine_field(data, "mock"), conversation_id))
        if "system_prompt" in data:
            conn.execute("UPDATE conversations SET system_prompt = ? WHERE id = ?", (text_field(data, "system_prompt", 2000), conversation_id))
        return {"conversation": store.conversation_public(get_conversation(conn, user, conversation_id))}


@app.delete("/api/conversations/{conversation_id}")
def delete_conversation(conversation_id: str, request: Request):
    user = current_user(request)
    with db() as conn:
        get_conversation(conn, user, conversation_id)
        conn.execute("DELETE FROM conversations WHERE id = ?", (conversation_id,))
    return {"ok": True}


@app.get("/api/conversations/{conversation_id}/export.md")
def export_conversation(conversation_id: str, request: Request):
    user = current_user(request)
    with db() as conn:
        row = get_conversation(conn, user, conversation_id)
        messages = get_messages(conn, conversation_id)
    lines = [f"# {row['title'] or 'Untitled conversation'}", "", f"Exported {time.strftime('%Y-%m-%d %H:%M UTC', time.gmtime())}. {len(messages)} messages.", ""]
    if row["system_prompt"]:
        lines += ["## Instructions", "", row["system_prompt"], ""]
    for m in messages:
        who = "You" if m["role"] == "user" else f"Assistant ({m['engine'] or 'unknown'})"
        lines += [f"## {who}", "", m["content"], ""]
        for a in json.loads(m["attachments"] or "[]"):
            lines += [f"Attached: {a['name']} ({len(a['text'])} characters)", ""]
    return PlainTextResponse("\n".join(lines), media_type="text/markdown; charset=utf-8")


# ---------------------------------------------------------------- turns and streaming

def title_from(text: str) -> str:
    words = " ".join(text.split())
    title = words[:48].rsplit(" ", 1)[0] if len(words) > 48 else words
    return title.strip(" .,:;!?") or "New conversation"


def parse_attachments(data: dict) -> list[dict]:
    raw = data.get("attachments") or []
    if not isinstance(raw, list) or len(raw) > settings.max_attachments:
        raise ApiError(413, "too_many_attachments", f"Attach at most {settings.max_attachments} files.")
    out = []
    for item in raw:
        if not isinstance(item, dict) or not isinstance(item.get("text"), str) or not isinstance(item.get("name"), str):
            raise ApiError(422, "invalid_attachment", "Attachments must be text files.")
        if len(item["text"]) > settings.max_attachment_chars:
            raise ApiError(413, "attachment_too_large", f"Each attached file can be at most {settings.max_attachment_chars} characters.")
        out.append({"name": item["name"].strip()[:80] or "file.txt", "text": item["text"]})
    return out


def begin_turn(conn, user, conversation, data: dict) -> dict:
    """Validate and apply the user's side of a turn (send, edit the last message, or regenerate).

    Returns the history to answer plus the new title, if this turn set one. Counts one message against today's cap.
    """
    mode = data.get("mode", "send")
    if mode not in ("send", "edit", "regenerate"):
        raise ApiError(422, "invalid_mode", "Unknown mode.")
    content = ""
    attachments: list[dict] = []
    if mode != "regenerate":
        raw = data.get("content")
        if not isinstance(raw, str) or not raw.strip():
            raise ApiError(422, "missing_field", "Write a message first.")
        content = raw.strip()
        if len(content) > settings.max_message_chars:
            raise ApiError(413, "message_too_long", f"Messages can be at most {settings.max_message_chars} characters.", max=settings.max_message_chars)
        attachments = parse_attachments(data)
    usage = store.usage_for(conn, user["id"])
    if usage["used"] >= usage["limit"]:
        raise ApiError(429, "daily_cap", f"You have used all {usage['limit']} messages for today. The count resets at midnight UTC.", usage=usage)

    cid = conversation["id"]
    rows = get_messages(conn, cid)
    if mode == "send" and len(rows) + 2 > settings.max_messages:
        raise ApiError(429, "conversation_full", "This conversation is full. Start a new one to keep going.")
    if mode == "regenerate":
        if not rows:
            raise ApiError(409, "nothing_to_regenerate", "There is nothing to regenerate yet.")
        if rows[-1]["role"] == "assistant":
            conn.execute("DELETE FROM messages WHERE id = ?", (rows[-1]["id"],))
    elif mode == "edit":
        last_user = next((m for m in reversed(rows) if m["role"] == "user"), None)
        if not last_user:
            raise ApiError(409, "nothing_to_edit", "There is no message to edit yet.")
        conn.execute("DELETE FROM messages WHERE conversation_id = ? AND id >= ?", (cid, last_user["id"]))
    user_message = None
    if mode != "regenerate":
        cur = conn.execute(
            "INSERT INTO messages(conversation_id, role, content, attachments, created_at) VALUES(?, 'user', ?, ?, ?)",
            (cid, content, json.dumps(attachments), now()),
        )
        user_message = conn.execute("SELECT * FROM messages WHERE id = ?", (cur.lastrowid,)).fetchone()
    rows = get_messages(conn, cid)
    title = None
    if not conversation["title"] and rows:
        title = title_from(next(m["content"] for m in rows if m["role"] == "user"))
        conn.execute("UPDATE conversations SET title = ? WHERE id = ?", (title, cid))
    conn.execute("UPDATE conversations SET updated_at = ? WHERE id = ?", (now(), cid))
    store.usage_add(conn, user["id"])
    history = [{"role": m["role"], "content": m["content"], "attachments": json.loads(m["attachments"] or "[]")} for m in rows]
    return {"history": history, "title": title, "user_message": user_message, "usage": store.usage_for(conn, user["id"])}


def save_reply(conversation_id: str, engine: str, text: str, status: str) -> dict:
    with db() as conn:
        cur = conn.execute(
            "INSERT INTO messages(conversation_id, role, content, engine, status, created_at) VALUES(?, 'assistant', ?, ?, ?, ?)",
            (conversation_id, text, engine, status, now()),
        )
        conn.execute("UPDATE conversations SET updated_at = ? WHERE id = ?", (now(), conversation_id))
        return store.message_public(conn.execute("SELECT * FROM messages WHERE id = ?", (cur.lastrowid,)).fetchone())


def sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, separators=(',', ':'))}\n\n"


@app.post("/api/conversations/{conversation_id}/chat")
async def chat(conversation_id: str, request: Request):
    """Answer with a Server-Sent Events stream: meta, title?, delta*, (done | error). ': hb' comments keep it alive."""
    user = current_user(request)
    data = await read_json(request)
    with db() as conn:
        conversation = get_conversation(conn, user, conversation_id)
        engine = conversation["engine"]
        key = None
        if engine == "ondevice":
            raise ApiError(409, "engine_runs_in_browser", "The on-device engine runs in the browser; post finished turns to /turns.")
        if engine == "byok":
            try:
                key = engines.resolve_key(data.get("key") if isinstance(data.get("key"), dict) else None)
            except EngineError as err:
                raise ApiError(403 if err.code == "byok_off_in_demo" else 400, err.code, err.message)
        turn = begin_turn(conn, user, conversation, data)
    system_prompt = conversation["system_prompt"]

    async def events():
        parts: list[str] = []
        saved = False
        try:
            yield sse("meta", {
                "engine": engine,
                "user_message": store.message_public(turn["user_message"]) if turn["user_message"] else None,
                "usage": turn["usage"],
            })
            if turn["title"]:
                yield sse("title", {"title": turn["title"]})
            try:
                async for kind, value in engines.stream_engine(engine, turn["history"], system_prompt, key):
                    if kind == "heartbeat":
                        yield ": hb\n\n"
                    else:
                        parts.append(value)
                        yield sse("delta", {"t": value})
            except EngineError as err:
                saved = True
                if parts:
                    save_reply(conversation_id, engine, "".join(parts), "error")
                yield sse("error", {"code": err.code, "message": err.message})
                return
            message = save_reply(conversation_id, engine, "".join(parts), "complete")
            saved = True
            yield sse("done", {"message": message, "usage": turn["usage"]})
        finally:
            # Client went away (Stop, closed tab): keep what was written so far.
            if not saved and parts:
                save_reply(conversation_id, engine, "".join(parts), "stopped")

    return StreamingResponse(events(), media_type="text/event-stream", headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})


@app.post("/api/conversations/{conversation_id}/turns")
async def record_turn(conversation_id: str, request: Request):
    """Store a turn that was answered in the browser by the on-device engine, so history stays in one place."""
    user = current_user(request)
    data = await read_json(request)
    reply = data.get("reply")
    if not isinstance(reply, str) or len(reply) > 20_000:
        raise ApiError(413, "reply_too_long", "That reply is too long to store.")
    with db() as conn:
        conversation = get_conversation(conn, user, conversation_id)
        if conversation["engine"] != "ondevice":
            raise ApiError(409, "wrong_engine", "Only the on-device engine posts finished turns.")
        turn = begin_turn(conn, user, conversation, data)
    message = save_reply(conversation_id, "ondevice", reply, "stopped" if data.get("stopped") else "complete") if reply else None
    return {
        "user_message": store.message_public(turn["user_message"]) if turn["user_message"] else None,
        "message": message,
        "title": turn["title"],
        "usage": turn["usage"],
    }


# ---------------------------------------------------------------- share links

@app.post("/api/conversations/{conversation_id}/share")
def create_share(conversation_id: str, request: Request):
    """Freeze a read-only snapshot. In demo mode only the owner can open it."""
    user = current_user(request)
    with db() as conn:
        row = get_conversation(conn, user, conversation_id)
        messages = get_messages(conn, conversation_id)
        if not messages:
            raise ApiError(409, "nothing_to_share", "Send a message before sharing.")
        snapshot = {
            "title": row["title"] or "Untitled conversation",
            "messages": [{"role": m["role"], "content": m["content"], "engine": m["engine"]} for m in messages],
        }
        share_id = secrets.token_urlsafe(16)
        conn.execute("DELETE FROM shares WHERE conversation_id = ?", (conversation_id,))
        conn.execute(
            "INSERT INTO shares(id, conversation_id, user_id, snapshot, created_at) VALUES(?, ?, ?, ?, ?)",
            (share_id, conversation_id, user["id"], json.dumps(snapshot), now()),
        )
    return {"share_id": share_id, "owner_only": settings.demo, "note": "Public share links are off in the demo. Only you can open this page." if settings.demo else ""}


@app.delete("/api/conversations/{conversation_id}/share")
def revoke_share(conversation_id: str, request: Request):
    user = current_user(request)
    with db() as conn:
        get_conversation(conn, user, conversation_id)
        conn.execute("DELETE FROM shares WHERE conversation_id = ?", (conversation_id,))
    return {"ok": True}


@app.get("/api/share/{share_id}")
def read_share(share_id: str, request: Request):
    with db() as conn:
        row = conn.execute("SELECT * FROM shares WHERE id = ?", (share_id,)).fetchone()
    if settings.demo:
        token = bearer(request)
        viewer = store.user_for_token(token) if token else None
        if not row or not viewer or viewer["id"] != row["user_id"]:
            raise ApiError(403, "share_owner_only", "Public share links are off in the demo. Sign in as the owner to see this page.")
    if not row:
        raise ApiError(404, "not_found", "This share link does not exist or was revoked.")
    return {**json.loads(row["snapshot"]), "created_at": row["created_at"], "owner_only": settings.demo}


# ---------------------------------------------------------------- admin

def mask_email(email: str) -> str:
    local, _, domain = email.partition("@")
    return f"{local[:1]}***@{domain[:1]}***"


@app.get("/api/admin/overview")
def admin_overview(request: Request):
    """Demo mode: read-only for any signed-in visitor, emails masked. Normal mode: the admin only."""
    user = current_user(request)
    with db() as conn:
        if not settings.demo and not is_admin(conn, user):
            raise ApiError(403, "admins_only", "Only the admin can open this page.")
        count = lambda sql, *args: conn.execute(sql, args).fetchone()[0]
        stats = {
            "users": count("SELECT COUNT(*) FROM users"),
            "conversations": count("SELECT COUNT(*) FROM conversations"),
            "messages": count("SELECT COUNT(*) FROM messages"),
            "messages_today": count("SELECT COALESCE(SUM(count), 0) FROM usage WHERE day = ?", store.today()),
            "share_links": count("SELECT COUNT(*) FROM shares"),
        }
        by_engine = {r["engine"]: r["n"] for r in conn.execute("SELECT engine, COUNT(*) AS n FROM messages WHERE role = 'assistant' GROUP BY engine")}
        rows = conn.execute(
            "SELECT u.id, u.email, u.created_at, (SELECT COUNT(*) FROM conversations c WHERE c.user_id = u.id) AS conversations "
            "FROM users u ORDER BY u.id DESC LIMIT 50"
        ).fetchall()
    users = [{"id": r["id"], "email": mask_email(r["email"]) if settings.demo else r["email"], "created_at": r["created_at"], "conversations": r["conversations"]} for r in rows]
    return {"read_only": settings.demo, "stats": stats, "by_engine": by_engine, "users": users}


@app.delete("/api/admin/users/{user_id}")
def admin_delete_user(user_id: int, request: Request):
    user = current_user(request)
    with db() as conn:
        if settings.demo:
            raise ApiError(403, "read_only_demo", "The demo admin view is read-only.")
        if not is_admin(conn, user):
            raise ApiError(403, "admins_only", "Only the admin can do that.")
        if user_id == user["id"]:
            raise ApiError(409, "cannot_delete_self", "Delete your own account from Settings.")
        conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
    return {"ok": True}


# ---------------------------------------------------------------- built frontend (single-container mode)

@app.api_route("/api/{rest:path}", methods=["GET", "POST", "PATCH", "DELETE", "PUT"])
def api_not_found(rest: str):
    raise ApiError(404, "not_found", "No such API route.")


_dist = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if (_dist / "index.html").is_file():
    app.mount("/", StaticFiles(directory=_dist, html=True), name="frontend")
