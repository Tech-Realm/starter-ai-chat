"""Each test gets a fresh app: its own data directory and its own environment."""
import importlib
import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BACKEND = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND))

ENV_NAMES = [
    "DEMO_MODE", "TRUST_PROXY", "ALLOWED_ORIGINS", "ADMIN_EMAIL", "OPENAI_API_KEY", "OPENAI_BASE_URL", "OPENAI_MODEL",
    "ALLOW_BROWSER_KEYS", "DAILY_MESSAGE_CAP", "MAX_MESSAGE_CHARS", "MAX_USERS", "MAX_CONVERSATIONS_PER_USER",
    "MAX_MESSAGES_PER_CONVERSATION", "SSE_HEARTBEAT_SECONDS",
]


@pytest.fixture
def make_app(tmp_path, monkeypatch):
    def build(**env):
        for name in ENV_NAMES:
            monkeypatch.delenv(name, raising=False)
        monkeypatch.setenv("DATA_DIR", str(tmp_path / f"data-{len(os.listdir(tmp_path))}"))
        monkeypatch.setenv("MOCK_DELAY_MS", "0")
        for name, value in env.items():
            monkeypatch.setenv(name, str(value))
        import store, engines, main
        for module in (store, engines, main):
            importlib.reload(module)
        return TestClient(main.app)
    return build


def sse_events(response):
    """Parse a text/event-stream body into [(event, data)] and count heartbeat comments."""
    import json
    events, beats = [], 0
    for block in response.text.split("\n\n"):
        if block.startswith(":"):
            beats += 1
            continue
        name = data = None
        for line in block.split("\n"):
            if line.startswith("event: "):
                name = line[7:]
            elif line.startswith("data: "):
                data = json.loads(line[6:])
        if name:
            events.append((name, data))
    return events, beats


@pytest.fixture
def helpers():
    class H:
        events = staticmethod(sse_events)

        @staticmethod
        def signup(client, email="ada@example.test", password="correct horse", name="Ada"):
            r = client.post("/api/auth/signup", json={"email": email, "password": password, "name": name})
            assert r.status_code == 200, r.text
            return {"Authorization": "Bearer " + r.json()["token"]}

        @staticmethod
        def chat(client, auth, cid, content=None, **extra):
            body = {"mode": "send", **extra}
            if content is not None:
                body["content"] = content
            return client.post(f"/api/conversations/{cid}/chat", json=body, headers=auth)
    return H
