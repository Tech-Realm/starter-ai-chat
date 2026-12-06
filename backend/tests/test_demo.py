"""Demo mode: safe to leave public."""
import time


def test_demo_banner_reset_link_and_owner_only_share(make_app, helpers):
    client = make_app(DEMO_MODE=1)
    info = client.get("/api/demo").json()
    assert info["demo"] is True and info["message"] == "Demo: data resets every 24 hours. Do not enter real personal data."
    assert 0 < info["next_reset_at"] - time.time() <= 24 * 3600
    assert client.get("/api/config").json()["demo"] is True

    auth = helpers.signup(client)
    assert client.get("/api/me", headers=auth).json()["user"]["is_admin"] is False

    # no outbound email: the reset link comes back in the response
    r = client.post("/api/auth/reset/request", json={"email": "ada@example.test"}).json()
    assert r["demo_notice"] == "In demo mode the email is shown here instead of being sent."
    assert client.post("/api/auth/reset/confirm", json={"token": r["reset_token"], "password": "brand new horse"}).json() == {"ok": True}
    assert client.get("/api/me", headers=auth).status_code == 401, "a reset signs every session out"
    assert client.post("/api/auth/reset/confirm", json={"token": r["reset_token"], "password": "brand new horse"}).status_code == 400
    auth = {"Authorization": "Bearer " + client.post("/api/auth/login", json={"email": "ada@example.test", "password": "brand new horse"}).json()["token"]}
    unknown = client.post("/api/auth/reset/request", json={"email": "nobody@example.test"}).json()
    assert "reset_token" not in unknown

    # share pages are owner-only: nothing a visitor types reaches anyone else
    cid = client.post("/api/conversations", json={}, headers=auth).json()["conversation"]["id"]
    helpers.chat(client, auth, cid, "my private thought")
    share = client.post(f"/api/conversations/{cid}/share", headers=auth).json()
    assert share["owner_only"] is True and "off in the demo" in share["note"]
    anonymous = client.get(f"/api/share/{share['share_id']}")
    assert anonymous.status_code == 403 and anonymous.json()["error"]["code"] == "share_owner_only"
    assert "private thought" not in anonymous.text
    other = helpers.signup(client, email="eve@example.test")
    assert client.get(f"/api/share/{share['share_id']}", headers=other).status_code == 403
    assert client.get("/api/share/does-not-exist", headers=other).status_code == 403, "no way to probe which ids exist"
    mine = client.get(f"/api/share/{share['share_id']}", headers=auth).json()
    assert mine["owner_only"] is True and mine["messages"][0]["content"] == "my private thought"

    # demo admin: read-only, masked emails, aggregate numbers
    overview = client.get("/api/admin/overview", headers=other).json()
    assert overview["read_only"] is True and overview["stats"]["users"] == 2
    assert {u["email"] for u in overview["users"]} == {"a***@e***", "e***@e***"}
    assert "ada@example.test" not in str(overview)
    assert client.delete(f"/api/admin/users/{overview['users'][0]['id']}", headers=other).json()["error"]["code"] == "read_only_demo"


def test_demo_refuses_to_proxy_any_key(make_app, helpers):
    # even with a key in the server environment, the demo is never an open proxy
    client = make_app(DEMO_MODE=1, OPENAI_API_KEY="test-key-not-real", OPENAI_BASE_URL="http://127.0.0.1:8342/v1")
    cfg = {e["id"]: e for e in client.get("/api/config").json()["engines"]}
    assert cfg["byok"]["available"] is False and cfg["byok"]["server_key"] is False
    assert "when you run it yourself" in cfg["byok"]["note"]
    auth = helpers.signup(client)
    cid = client.post("/api/conversations", json={"engine": "byok"}, headers=auth).json()["conversation"]["id"]
    for key in (None, {"base_url": "http://127.0.0.1:8342/v1", "api_key": "test-key-not-real", "model": "m"}):
        r = helpers.chat(client, auth, cid, "hi", **({"key": key} if key else {}))
        assert r.status_code == 403 and r.json()["error"]["code"] == "byok_off_in_demo"
        assert "when you run it yourself" in r.json()["error"]["message"]
    assert client.get(f"/api/conversations/{cid}", headers=auth).json()["messages"] == [], "nothing was stored or sent"
    assert client.get("/api/me", headers=auth).json()["usage"]["used"] == 0


def test_demo_wipe_is_lazy_and_complete(make_app, helpers):
    client = make_app(DEMO_MODE=1)
    auth = helpers.signup(client)
    cid = client.post("/api/conversations", json={}, headers=auth).json()["conversation"]["id"]
    helpers.chat(client, auth, cid, "hello")
    client.post(f"/api/conversations/{cid}/share", headers=auth)
    import store
    with store.db() as conn:
        store.meta_set(conn, "next_reset_at", str(int(time.time()) - 5))
    info = client.get("/api/demo").json()  # any request after the deadline triggers the wipe
    assert info["next_reset_at"] > time.time() + 23 * 3600
    assert client.get("/api/me", headers=auth).status_code == 401
    with store.db() as conn:
        for table in store.USER_TABLES:
            assert conn.execute(f"SELECT COUNT(*) FROM {table} WHERE 1").fetchone()[0] == (1 if table == "rate" else 0), table
    # a restart (the platform sleeps the app) also runs the check
    with store.db() as conn:
        store.meta_set(conn, "next_reset_at", str(int(time.time()) - 5))
    store.init_db()
    with store.db() as conn:
        assert int(store.meta_get(conn, "next_reset_at")) > time.time()


def test_demo_rate_limits(make_app, helpers):
    client = make_app(DEMO_MODE=1, TRUST_PROXY=1)
    ip = {"CF-Connecting-IP": "203.0.113.7"}
    # sign-ups: 5 a day per address
    for i in range(5):
        assert client.post("/api/auth/signup", json={"email": f"u{i}@example.test", "password": "correct horse"}, headers=ip).status_code == 200
    r = client.post("/api/auth/signup", json={"email": "u6@example.test", "password": "correct horse"}, headers=ip)
    assert r.status_code == 429 and r.json()["error"]["code"] == "rate_limited" and int(r.headers["retry-after"]) > 0
    # another visitor is not affected
    assert client.post("/api/auth/signup", json={"email": "v@example.test", "password": "correct horse"}, headers={"CF-Connecting-IP": "203.0.113.8"}).status_code == 200
    # login attempts: 10 per 10 minutes
    codes = [client.post("/api/auth/login", json={"email": "u0@example.test", "password": "wrong"}, headers=ip).status_code for _ in range(11)]
    assert codes == [401] * 10 + [429]
    # general API: 120 a minute
    other = {"X-Forwarded-For": "198.51.100.9, 10.0.0.1"}
    codes = [client.get("/api/config", headers=other).status_code for _ in range(125)]
    if codes.count(429) == 0:  # the minute rolled over mid-loop; the next window must trip
        codes = [client.get("/api/config", headers=other).status_code for _ in range(125)]
    assert codes[0] == 200 and 429 in codes
    assert client.get("/api/health", headers=other).status_code == 200, "health stays reachable"


def test_demo_caps(make_app, helpers):
    client = make_app(DEMO_MODE=1, MAX_USERS=1, MAX_CONVERSATIONS_PER_USER=2, MAX_MESSAGES_PER_CONVERSATION=2)
    auth = helpers.signup(client)
    r = client.post("/api/auth/signup", json={"email": "late@example.test", "password": "correct horse"})
    assert r.status_code == 429 and r.json()["error"]["code"] == "signups_full"
    a = client.post("/api/conversations", json={}, headers=auth).json()["conversation"]["id"]
    client.post("/api/conversations", json={}, headers=auth)
    assert client.post("/api/conversations", json={}, headers=auth).json()["error"]["code"] == "too_many_conversations"
    helpers.chat(client, auth, a, "one")
    assert helpers.chat(client, auth, a, "two").json()["error"]["code"] == "conversation_full"
    big = [{"name": "a.txt", "text": "x" * 20_001}]
    assert helpers.chat(client, auth, a, "file", attachments=big).json()["error"]["code"] == "attachment_too_large"
    four = [{"name": f"{i}.txt", "text": "x"} for i in range(4)]
    assert helpers.chat(client, auth, a, "files", attachments=four).json()["error"]["code"] == "too_many_attachments"
    assert client.post("/api/prompts", json={"name": "n", "body": "b" * 2001}, headers=auth).status_code == 413


def test_cors_allow_list(make_app):
    client = make_app(ALLOWED_ORIGINS="https://chat.example.test, https://other.example.test/")
    ok = client.options("/api/auth/login", headers={"Origin": "https://chat.example.test", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization,content-type"})
    assert ok.status_code == 200 and ok.headers["access-control-allow-origin"] == "https://chat.example.test"
    bad = client.options("/api/auth/login", headers={"Origin": "https://evil.example.test", "Access-Control-Request-Method": "POST"})
    assert "access-control-allow-origin" not in bad.headers
