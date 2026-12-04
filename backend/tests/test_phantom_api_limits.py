"""Found by the engineer in the six-person test: bad input has to be refused, not guessed at."""


def test_unknown_hunt_fields_and_silly_limits_are_refused(client, auth_headers):
    assert client.post("/api/v1/phantom/hunt", json={"country": "Atlantis"}, headers=auth_headers).status_code == 422
    for n in (-5, 0, 999999):
        assert client.get(f"/api/v1/phantom/who-to-call?limit={n}").status_code == 422
    r = client.get("/api/v1/phantom/who-to-call?limit=5")
    assert r.status_code == 200 and r.headers["X-Content-Type-Options"] == "nosniff"


def test_ask_without_a_model_says_so_instead_of_failing(client, auth_headers, monkeypatch):
    from app.phantom import llm

    async def none(*a, **k):
        raise llm.NoAIProvider("no model")
    monkeypatch.setattr("app.phantom.chat.ask", none)    # what chat.ask raises when every LLM call is refused
    r = client.post("/api/v1/phantom/ask", json={"question": "how many projects are live in Johor"}, headers=auth_headers)
    assert r.status_code == 503 and "AI model" in r.json()["detail"]
