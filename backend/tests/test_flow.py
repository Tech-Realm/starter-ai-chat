"""Walks the whole product in normal mode, start to finish."""
import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer


def test_health_and_errors(make_app):
    client = make_app()
    r = client.get("/api/health")
    assert r.json() == {"ok": True}
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["x-frame-options"] == "DENY"
    r = client.get("/api/nope")
    assert r.status_code == 404 and r.json()["error"]["code"] == "not_found"
    r = client.get("/api/me")
    assert r.status_code == 401 and r.json()["error"]["code"] == "not_signed_in"
    r = client.post("/api/auth/signup", content=b"{not json", headers={"Content-Type": "application/json"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "invalid_json"
    r = client.post("/api/auth/signup", content=b"x" * 300_000)
    assert r.status_code == 413 and r.json()["error"]["code"] == "body_too_large"


def test_full_walk(make_app, helpers):
    client = make_app(DAILY_MESSAGE_CAP=4, MAX_MESSAGE_CHARS=200)
    cfg = client.get("/api/config").json()
    assert cfg["demo"] is False and [e["id"] for e in cfg["engines"]] == ["mock", "ondevice", "byok"]
    assert len(cfg["presets"]) >= 3

    # sign up
    assert client.post("/api/auth/signup", json={"email": "nope", "password": "correct horse"}).json()["error"]["code"] == "invalid_email"
    assert client.post("/api/auth/signup", json={"email": "a@b.test", "password": "short"}).json()["error"]["code"] == "weak_password"
    auth = helpers.signup(client)
    assert client.post("/api/auth/signup", json={"email": "ada@example.test", "password": "correct horse"}).status_code == 409
    me = client.get("/api/me", headers=auth).json()
    assert me["user"]["email"] == "ada@example.test" and me["user"]["is_admin"] is True
    assert me["usage"] == {"used": 0, "limit": 4, "resets_at": me["usage"]["resets_at"]}

    # new conversation -> streamed mock reply
    cid = client.post("/api/conversations", json={}, headers=auth).json()["conversation"]["id"]
    r = helpers.chat(client, auth, cid, "Show me what you can render, please")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/event-stream")
    events, _ = helpers.events(r)
    names = [n for n, _ in events]
    assert names[0] == "meta" and names[1] == "title" and names[-1] == "done"
    deltas = [d["t"] for n, d in events if n == "delta"]
    assert len(deltas) > 50, "the reply should arrive as many small chunks"
    reply = "".join(deltas)
    assert "```python" in reply and "| Engine |" in reply and "demo assistant" in reply
    done = events[-1][1]
    assert done["message"]["content"] == reply and done["message"]["engine"] == "mock" and done["usage"]["used"] == 1
    assert events[1][1]["title"] == "Show me what you can render, please"

    # deterministic: the same question gives the same reply
    cid2 = client.post("/api/conversations", json={}, headers=auth).json()["conversation"]["id"]
    again, _ = helpers.events(helpers.chat(client, auth, cid2, "Show me what you can render, please"))
    assert "".join(d["t"] for n, d in again if n == "delta") == reply

    # rename, search, list order
    r = client.patch(f"/api/conversations/{cid}", json={"title": "Rendering tour"}, headers=auth)
    assert r.json()["conversation"]["title"] == "Rendering tour"
    assert client.patch(f"/api/conversations/{cid}", json={"title": "x" * 81}, headers=auth).status_code == 413
    found = client.get("/api/conversations", params={"q": "tour"}, headers=auth).json()["conversations"]
    assert [c["id"] for c in found] == [cid]
    found = client.get("/api/conversations", params={"q": "sit behind a rule"}, headers=auth).json()["conversations"]
    assert {c["id"] for c in found} == {cid, cid2}, "search also looks inside messages"
    assert client.get("/api/conversations", params={"q": "100%_nothing"}, headers=auth).json()["conversations"] == []
    assert len(client.get("/api/conversations", headers=auth).json()["conversations"]) == 2

    # system prompt: saved presets + per conversation, and the mock reports it
    p = client.post("/api/prompts", json={"name": "Pirate", "body": "Answer like a ship's navigator."}, headers=auth).json()["prompt"]
    assert [x["name"] for x in client.get("/api/prompts", headers=auth).json()["prompts"]] == ["Pirate"]
    client.patch(f"/api/conversations/{cid}", json={"system_prompt": p["body"]}, headers=auth)
    events, _ = helpers.events(helpers.chat(client, auth, cid, "hello there", attachments=[{"name": "notes.md", "text": "# hi"}]))
    text = "".join(d["t"] for n, d in events if n == "delta")
    assert "ship's navigator" in text and "`notes.md` (4 characters)" in text and "turn 2" in text
    assert client.delete(f"/api/prompts/{p['id']}", headers=auth).json() == {"ok": True}

    # regenerate replaces the last reply; edit replaces the last user message
    before = client.get(f"/api/conversations/{cid}", headers=auth).json()["messages"]
    assert [m["role"] for m in before] == ["user", "assistant", "user", "assistant"]
    assert before[2]["attachments"] == [{"name": "notes.md", "chars": 4}]
    events, _ = helpers.events(client.post(f"/api/conversations/{cid}/chat", json={"mode": "regenerate"}, headers=auth))
    assert events[0][1]["user_message"] is None and events[-1][0] == "done"
    after = client.get(f"/api/conversations/{cid}", headers=auth).json()["messages"]
    assert len(after) == 4 and after[3]["id"] != before[3]["id"] and after[3]["content"] == before[3]["content"]

    # share: public, sanitised snapshot that the owner can revoke
    share_id = client.post(f"/api/conversations/{cid}/share", headers=auth).json()["share_id"]
    shared = client.get(f"/api/share/{share_id}")  # no auth header: public in normal mode
    assert shared.status_code == 200 and shared.headers["x-robots-tag"].startswith("noindex")
    body = shared.json()
    assert body["title"] == "Rendering tour" and len(body["messages"]) == 4 and body["owner_only"] is False
    assert set(body["messages"][0]) == {"role", "content", "engine"}, "no ids, emails or attachments leak into a share"
    assert client.get(f"/api/conversations/{cid}", headers=auth).json()["conversation"]["share_id"] == share_id
    assert client.delete(f"/api/conversations/{cid}/share", headers=auth).json() == {"ok": True}
    assert client.get(f"/api/share/{share_id}").status_code == 404

    # usage cap: 4 used (3 sends + 1 regenerate), the next is a clean 429; long messages are 413
    assert client.get("/api/me", headers=auth).json()["usage"]["used"] == 4
    r = helpers.chat(client, auth, cid, "one more?")
    assert r.status_code == 429
    err = r.json()["error"]
    assert err["code"] == "daily_cap" and err["usage"]["used"] == 4 and err["usage"]["limit"] == 4
    assert len(client.get(f"/api/conversations/{cid}", headers=auth).json()["messages"]) == 4, "a refused message is not stored"
    assert helpers.chat(client, auth, cid, "y" * 201).json()["error"]["code"] == "message_too_long"

    # export
    r = client.get(f"/api/conversations/{cid}/export.md", headers=auth)
    assert r.headers["content-type"].startswith("text/markdown")
    assert r.text.startswith("# Rendering tour") and "## You" in r.text and "## Assistant (mock)" in r.text and "## Instructions" in r.text

    # settings
    r = client.patch("/api/me", json={"settings": {"theme": "dark", "default_engine": "ondevice", "default_system_prompt": "Be brief.", "bogus": 1}}, headers=auth)
    assert r.json()["user"]["settings"] == {"theme": "dark", "default_engine": "ondevice", "default_system_prompt": "Be brief."}
    fresh = client.post("/api/conversations", json={}, headers=auth).json()["conversation"]
    assert fresh["engine"] == "ondevice" and fresh["system_prompt"] == "Be brief."

    # log out, log in
    assert client.post("/api/auth/logout", headers=auth).json() == {"ok": True}
    assert client.get("/api/me", headers=auth).status_code == 401
    assert client.post("/api/auth/login", json={"email": "ada@example.test", "password": "wrong horse"}).status_code == 401
    r = client.post("/api/auth/login", json={"email": "ADA@example.test", "password": "correct horse"})
    auth = {"Authorization": "Bearer " + r.json()["token"]}
    assert len(client.get("/api/conversations", headers=auth).json()["conversations"]) == 3

    # password reset (normal mode never returns the token)
    r = client.post("/api/auth/reset/request", json={"email": "ada@example.test"}).json()
    assert "reset_token" not in r and r["ok"] is True
    assert client.post("/api/auth/reset/confirm", json={"token": "nope", "password": "another horse"}).status_code == 400

    # delete account: needs the password, removes everything
    assert client.request("DELETE", "/api/me", json={"password": "nope"}, headers=auth).status_code == 403
    assert client.request("DELETE", "/api/me", json={"password": "correct horse"}, headers=auth).json() == {"ok": True}
    assert client.get("/api/me", headers=auth).status_code == 401
    import store
    with store.db() as conn:
        for table in ("users", "sessions", "conversations", "messages", "shares", "usage"):
            assert conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] == 0, table


def test_edit_last_message_and_isolation(make_app, helpers):
    client = make_app()
    ada = helpers.signup(client)
    bob = helpers.signup(client, email="bob@example.test")
    cid = client.post("/api/conversations", json={}, headers=ada).json()["conversation"]["id"]
    helpers.chat(client, ada, cid, "first question")
    helpers.chat(client, ada, cid, "second question")
    events, _ = helpers.events(helpers.chat(client, ada, cid, "second question, fixed", mode="edit"))
    assert events[-1][0] == "done"
    messages = client.get(f"/api/conversations/{cid}", headers=ada).json()["messages"]
    assert [m["content"] for m in messages if m["role"] == "user"] == ["first question", "second question, fixed"]
    assert len(messages) == 4
    # another account cannot see, change, stream into, share or export it
    for call in (
        lambda: client.get(f"/api/conversations/{cid}", headers=bob),
        lambda: client.patch(f"/api/conversations/{cid}", json={"title": "mine"}, headers=bob),
        lambda: helpers.chat(client, bob, cid, "hi"),
        lambda: client.post(f"/api/conversations/{cid}/share", headers=bob),
        lambda: client.get(f"/api/conversations/{cid}/export.md", headers=bob),
        lambda: client.delete(f"/api/conversations/{cid}", headers=bob),
    ):
        assert call().status_code == 404
    assert client.get("/api/conversations", headers=bob).json()["conversations"] == []
    # admin: first account is admin, others are not
    assert client.get("/api/admin/overview", headers=bob).status_code == 403
    overview = client.get("/api/admin/overview", headers=ada).json()
    assert overview["read_only"] is False and overview["stats"]["users"] == 2 and overview["users"][0]["email"] == "bob@example.test"
    bob_id = overview["users"][0]["id"]
    assert client.delete(f"/api/admin/users/{bob_id}", headers=ada).json() == {"ok": True}
    assert client.get("/api/me", headers=bob).status_code == 401
    assert client.delete(f"/api/conversations/{cid}", headers=ada).json() == {"ok": True}


def test_ondevice_turns_are_stored(make_app, helpers):
    client = make_app(DAILY_MESSAGE_CAP=2)
    auth = helpers.signup(client)
    cid = client.post("/api/conversations", json={"engine": "ondevice"}, headers=auth).json()["conversation"]["id"]
    assert helpers.chat(client, auth, cid, "hi").json()["error"]["code"] == "engine_runs_in_browser"
    r = client.post(f"/api/conversations/{cid}/turns", json={"mode": "send", "content": "What is 2 + 2?", "reply": "4."}, headers=auth).json()
    assert r["title"] == "What is 2 + 2" and r["message"]["engine"] == "ondevice" and r["usage"]["used"] == 1
    r = client.post(f"/api/conversations/{cid}/turns", json={"mode": "regenerate", "reply": "Four.", "stopped": True}, headers=auth).json()
    assert r["message"]["status"] == "stopped"
    messages = client.get(f"/api/conversations/{cid}", headers=auth).json()["messages"]
    assert [(m["role"], m["content"]) for m in messages] == [("user", "What is 2 + 2?"), ("assistant", "Four.")]
    assert client.post(f"/api/conversations/{cid}/turns", json={"mode": "send", "content": "again", "reply": "no"}, headers=auth).status_code == 429
    mock = client.post("/api/conversations", json={}, headers=auth).json()["conversation"]["id"]
    assert client.post(f"/api/conversations/{mock}/turns", json={"mode": "send", "content": "x", "reply": "y"}, headers=auth).status_code == 409


def test_heartbeat_comments(make_app, helpers):
    client = make_app(SSE_HEARTBEAT_SECONDS="0.01", MOCK_DELAY_MS=30)
    auth = helpers.signup(client)
    cid = client.post("/api/conversations", json={}, headers=auth).json()["conversation"]["id"]
    events, beats = helpers.events(helpers.chat(client, auth, cid, "hello"))
    assert beats > 3 and events[-1][0] == "done"


class _FakeOpenAI(BaseHTTPRequestHandler):
    seen = {}

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        type(self).seen = {"auth": self.headers["Authorization"], "path": self.path, "body": body}
        if body["model"] == "broken":
            self.send_response(401)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"error":{"message":"Incorrect key provided."}}')
            return
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        for word in ["Hello", " from", " the", " stub."]:
            self.wfile.write(("data: " + json.dumps({"choices": [{"delta": {"content": word}}]}) + "\n\n").encode())
        self.wfile.write(b"data: [DONE]\n\n")

    def log_message(self, *args):
        pass


def test_own_key_proxy_in_normal_mode(make_app, helpers):
    server = HTTPServer(("127.0.0.1", 8341), _FakeOpenAI)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        client = make_app()
        auth = helpers.signup(client)
        cid = client.post("/api/conversations", json={"engine": "byok", "system_prompt": "Be kind."}, headers=auth).json()["conversation"]["id"]
        assert helpers.chat(client, auth, cid, "hi").json()["error"]["code"] == "byok_no_key"
        key = {"base_url": "http://127.0.0.1:8341/v1", "api_key": "test-key-not-real", "model": "tiny"}
        events, _ = helpers.events(helpers.chat(client, auth, cid, "hi", key=key))
        assert "".join(d["t"] for n, d in events if n == "delta") == "Hello from the stub."
        assert events[-1][1]["message"]["engine"] == "byok"
        seen = _FakeOpenAI.seen
        assert seen["auth"] == "Bearer test-key-not-real" and seen["path"] == "/v1/chat/completions"
        assert seen["body"]["messages"] == [{"role": "system", "content": "Be kind."}, {"role": "user", "content": "hi"}]
        # upstream errors arrive as a clean error event, and the key is never stored
        events, _ = helpers.events(helpers.chat(client, auth, cid, "again", key={**key, "model": "broken"}))
        assert events[-1][0] == "error" and "401" in events[-1][1]["message"] and "Incorrect key" in events[-1][1]["message"]
        import store
        assert b"test-key-not-real" not in store.settings.db_path.read_bytes()
        assert helpers.chat(client, auth, cid, "x", key={**key, "base_url": "ftp://example.test"}).json()["error"]["code"] == "byok_bad_url"
        assert helpers.chat(client, auth, cid, "x", key={**key, "base_url": "http://169.254.169.254/v1"}).json()["error"]["code"] == "byok_bad_url"
    finally:
        server.shutdown()
        server.server_close()
