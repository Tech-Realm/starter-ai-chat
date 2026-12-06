"""Settings, SQLite storage and the small helpers every route shares.

Everything that must survive a restart lives in SQLite (sessions, rate-limit
windows, the demo reset clock), because the hosting platform may put the app to
sleep and start a fresh process on the next request.
"""
from __future__ import annotations

import hashlib
import json
import os
import secrets
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path


def _flag(name: str, default: str = "0") -> bool:
    return os.environ.get(name, default).strip().lower() in ("1", "true", "yes", "on")


def _int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, "") or default)
    except ValueError:
        return default


class Settings:
    """Read once at import. Tests reload this module after changing the environment."""

    def __init__(self) -> None:
        self.data_dir = Path(os.environ.get("DATA_DIR") or "./data").resolve()
        self.demo = _flag("DEMO_MODE")
        self.trust_proxy = _flag("TRUST_PROXY")
        origins = os.environ.get("ALLOWED_ORIGINS", "").strip()
        self.allowed_origins = [o.strip().rstrip("/") for o in origins.split(",") if o.strip()] or ["*"]
        self.admin_email = os.environ.get("ADMIN_EMAIL", "").strip().lower()
        # Engine 3: an OpenAI-compatible endpoint. Never used in demo mode.
        self.openai_key = os.environ.get("OPENAI_API_KEY", "").strip()
        self.openai_base = (os.environ.get("OPENAI_BASE_URL", "").strip() or "https://api.openai.com/v1").rstrip("/")
        self.openai_model = os.environ.get("OPENAI_MODEL", "").strip() or "gpt-4o-mini"
        self.browser_keys = _flag("ALLOW_BROWSER_KEYS", "1")
        # Limits
        self.daily_cap = _int("DAILY_MESSAGE_CAP", 40)
        self.max_message_chars = _int("MAX_MESSAGE_CHARS", 4000)
        self.max_users = _int("MAX_USERS", 2000)
        self.max_conversations = _int("MAX_CONVERSATIONS_PER_USER", 60)
        self.max_messages = _int("MAX_MESSAGES_PER_CONVERSATION", 200)
        self.max_prompts = 20
        self.max_body_bytes = 256 * 1024
        self.max_attachments = 3
        self.max_attachment_chars = 20_000
        # Streaming
        self.mock_delay_ms = _int("MOCK_DELAY_MS", 22)
        self.heartbeat_s = float(os.environ.get("SSE_HEARTBEAT_SECONDS", "") or 15)
        self.reset_hours = 24
        self.session_days = 30

    @property
    def db_path(self) -> Path:
        return self.data_dir / "app.db"


settings = Settings()

SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  pw_salt BLOB NOT NULL,
  pw_hash BLOB NOT NULL,
  settings TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reset_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS prompts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  engine TEXT NOT NULL DEFAULT 'mock',
  system_prompt TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS conversations_user ON conversations(user_id, updated_at DESC);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  attachments TEXT NOT NULL DEFAULT '[]',
  engine TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'complete',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_conversation ON messages(conversation_id, id);
CREATE TABLE IF NOT EXISTS shares (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL UNIQUE REFERENCES conversations(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  snapshot TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS usage (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);
CREATE TABLE IF NOT EXISTS rate (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires_at INTEGER NOT NULL);
"""

USER_TABLES = ("shares", "messages", "conversations", "prompts", "usage", "reset_tokens", "sessions", "users", "rate")


def now() -> int:
    return int(time.time())


@contextmanager
def db():
    conn = sqlite3.connect(settings.db_path, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db() -> None:
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    with db() as conn:
        conn.execute("PRAGMA journal_mode = WAL")
        conn.executescript(SCHEMA)
    demo_tick()


# ---------------------------------------------------------------- demo reset

def meta_get(conn, key: str) -> str | None:
    row = conn.execute("SELECT value FROM meta WHERE key = ?", (key,)).fetchone()
    return row["value"] if row else None


def meta_set(conn, key: str, value: str) -> None:
    conn.execute("INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", (key, value))


def demo_tick() -> int | None:
    """Lazy 24 h wipe. Called on startup and on every request; cheap when nothing is due."""
    if not settings.demo:
        return None
    with db() as conn:
        due = meta_get(conn, "next_reset_at")
        t = now()
        if due is None:
            due = str(t + settings.reset_hours * 3600)
            meta_set(conn, "next_reset_at", due)
        elif t >= int(due):
            for table in USER_TABLES:
                conn.execute(f"DELETE FROM {table}")
            due = str(t + settings.reset_hours * 3600)
            meta_set(conn, "next_reset_at", due)
            meta_set(conn, "last_reset_at", str(t))
        return int(due)


# ---------------------------------------------------------------- rate limits

def rate_hit(bucket: str, limit: int, window_s: int) -> int:
    """Count one hit in a fixed window. Returns 0 when allowed, else seconds until the window ends."""
    t = now()
    start = t - (t % window_s)
    key = f"{bucket}:{start}"
    with db() as conn:
        if secrets.randbelow(200) == 0:
            conn.execute("DELETE FROM rate WHERE expires_at < ?", (t,))
        conn.execute(
            "INSERT INTO rate(key, count, expires_at) VALUES(?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = count + 1",
            (key, start + window_s),
        )
        count = conn.execute("SELECT count FROM rate WHERE key = ?", (key,)).fetchone()["count"]
    return 0 if count <= limit else max(1, start + window_s - t)


# ---------------------------------------------------------------- passwords and tokens

def hash_password(password: str, salt: bytes | None = None) -> tuple[bytes, bytes]:
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=2**14, r=8, p=1, dklen=32)
    return salt, digest


def verify_password(password: str, salt: bytes, expected: bytes) -> bool:
    return secrets.compare_digest(hash_password(password, salt)[1], expected)


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def new_session(conn, user_id: int) -> str:
    token = secrets.token_urlsafe(32)
    t = now()
    conn.execute(
        "INSERT INTO sessions(token_hash, user_id, created_at, expires_at) VALUES(?, ?, ?, ?)",
        (token_hash(token), user_id, t, t + settings.session_days * 86400),
    )
    return token


def user_for_token(token: str):
    with db() as conn:
        return conn.execute(
            "SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?",
            (token_hash(token), now()),
        ).fetchone()


# ---------------------------------------------------------------- usage

def today() -> str:
    return time.strftime("%Y-%m-%d", time.gmtime())


def usage_for(conn, user_id: int) -> dict:
    row = conn.execute("SELECT count FROM usage WHERE user_id = ? AND day = ?", (user_id, today())).fetchone()
    t = now()
    return {"used": row["count"] if row else 0, "limit": settings.daily_cap, "resets_at": t - (t % 86400) + 86400}


def usage_add(conn, user_id: int) -> None:
    conn.execute(
        "INSERT INTO usage(user_id, day, count) VALUES(?, ?, 1) ON CONFLICT(user_id, day) DO UPDATE SET count = count + 1",
        (user_id, today()),
    )


# ---------------------------------------------------------------- row shapes

def user_public(row, admin: bool) -> dict:
    try:
        prefs = json.loads(row["settings"] or "{}")
    except ValueError:
        prefs = {}
    return {"id": row["id"], "email": row["email"], "name": row["name"], "settings": prefs, "is_admin": admin, "created_at": row["created_at"]}


def message_public(row) -> dict:
    return {
        "id": row["id"],
        "role": row["role"],
        "content": row["content"],
        "attachments": [{"name": a["name"], "chars": len(a["text"])} for a in json.loads(row["attachments"] or "[]")],
        "engine": row["engine"],
        "status": row["status"],
        "created_at": row["created_at"],
    }


def conversation_public(row) -> dict:
    return {
        "id": row["id"],
        "title": row["title"],
        "engine": row["engine"],
        "system_prompt": row["system_prompt"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
        "share_id": row["share_id"] if "share_id" in row.keys() else None,
    }
