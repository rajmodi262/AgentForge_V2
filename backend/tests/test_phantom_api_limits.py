"""Found by the engineer in the six-person test: bad input has to be refused, not guessed at."""


def test_unknown_hunt_fields_and_silly_limits_are_refused(client, auth_headers):
    assert client.post("/api/v1/phantom/hunt", json={"country": "Atlantis"}, headers=auth_headers).status_code == 422
    for n in (-5, 0, 999999):
        assert client.get(f"/api/v1/phantom/who-to-call?limit={n}").status_code == 422
    r = client.get("/api/v1/phantom/who-to-call?limit=5")
    assert r.status_code == 200 and r.headers["X-Content-Type-Options"] == "nosniff"
